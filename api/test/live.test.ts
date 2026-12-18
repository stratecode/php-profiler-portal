import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { LiveHub, matchesRequest, parseFilter, type LiveRequest } from "../src/live.js";

const ev = (o: Partial<LiveRequest> = {}): LiveRequest => ({
  ts: "t", app: "shop", host: "h", pid: 1, req: 1, rid: "h:1:1:0", wall_ns: 5, datagrams: 1,
  http_method: "GET", http_path: "/orders/42", http_route_key: "/orders/{id}", http_status: 200, ...o,
});

class FakeWs extends EventEmitter {
  OPEN = 1;
  readyState = 1;
  sent: any[] = [];
  send(s: string) { this.sent.push(JSON.parse(s)); }
  ping() {}
  requests() { return this.sent.filter((m) => m.type === "request").map((m) => m.data.rid); }
}
const tick = () => new Promise((r) => setTimeout(r, 5));

describe("parseFilter / matchesRequest", () => {
  it("sanitises input and matches app, method, url, status", () => {
    const f = parseFilter({ app: "shop", method: "get", url: "ORDERS", status: "5xx", fn: "x".repeat(500), junk: 1 });
    expect(f.method).toBe("GET");
    expect(f.fn).toHaveLength(200);
    expect(parseFilter({ status: "bad" }).status).toBe("");
    expect(matchesRequest(ev(), parseFilter({ method: "post" }))).toBe(false);
    expect(matchesRequest(ev(), parseFilter({ url: "orders/{ID}" }))).toBe(true); // route key
    expect(matchesRequest(ev(), parseFilter({ url: "orders/42" }))).toBe(true); // path
    expect(matchesRequest(ev(), parseFilter({ url: "cart" }))).toBe(false);
    expect(matchesRequest(ev({ http_status: 503 }), parseFilter({ status: "5xx" }))).toBe(true);
    expect(matchesRequest(ev({ http_status: 503 }), parseFilter({ status: "503" }))).toBe(true);
    expect(matchesRequest(ev(), parseFilter({ status: "404" }))).toBe(false);
    expect(matchesRequest(ev({ http_method: undefined, http_path: undefined, http_route_key: undefined }), parseFilter({ url: "orders" }))).toBe(false); // CLI has no url
    expect(matchesRequest(ev({ app: "other" }), parseFilter({ app: "shop" }))).toBe(false);
  });
});

describe("LiveHub", () => {
  it("delivers only matching requests and lets the client change its filter on the fly", async () => {
    const hub = new LiveHub();
    const ws = new FakeWs();
    hub.add(ws as any, parseFilter({ url: "orders" }));
    hub.broadcast(ev({ rid: "a" }));
    hub.broadcast(ev({ rid: "b", http_path: "/cart", http_route_key: "/cart" }));
    ws.emit("message", JSON.stringify({ type: "filter", filter: { url: "cart" } }));
    hub.broadcast(ev({ rid: "c" }));
    hub.broadcast(ev({ rid: "d", http_path: "/cart", http_route_key: "/cart" }));
    expect(ws.requests()).toEqual(["a", "d"]);
    expect(ws.sent.find((m) => m.type === "filter").filter.url).toBe("cart");
    ws.emit("message", "not json");
    ws.emit("message", JSON.stringify({ type: "filter" }));
    expect(ws.requests()).toEqual(["a", "d"]);
  });

  it("class/method filter asks the call paths and forwards only hits", async () => {
    const asked: string[] = [];
    const hub = new LiveHub(async (e, term) => { asked.push(`${e.rid}:${term}`); return e.rid === "hit"; });
    const ws = new FakeWs();
    hub.add(ws as any, parseFilter({ fn: "OrderRepository::find", method: "GET" }));
    hub.broadcast(ev({ rid: "hit" }));
    hub.broadcast(ev({ rid: "miss" }));
    hub.broadcast(ev({ rid: "post", http_method: "POST" })); // cheap filters run first: no lookup
    await tick();
    expect(ws.requests()).toEqual(["hit"]);
    expect(asked).toEqual(["hit:OrderRepository::find", "miss:OrderRepository::find"]);
  });

  it("drops a late class match when the client has changed or cleared the filter, and caps lookups", async () => {
    let release!: (v: boolean) => void;
    const hub = new LiveHub(() => new Promise<boolean>((r) => (release = r)), 1);
    const ws = new FakeWs();
    hub.add(ws as any, parseFilter({ fn: "A" }));
    hub.broadcast(ev({ rid: "x" }));
    hub.broadcast(ev({ rid: "y" })); // over the in-flight cap: skipped
    ws.emit("message", JSON.stringify({ type: "filter", filter: { fn: "" } }));
    release(true);
    await tick();
    expect(ws.requests()).toEqual([]);
    hub.broadcast(ev({ rid: "z" })); // filter is now empty: straight through
    expect(ws.requests()).toEqual(["z"]);
  });

  it("forgets closed clients", () => {
    const hub = new LiveHub();
    const ws = new FakeWs();
    hub.add(ws as any);
    expect(hub.size).toBe(1);
    ws.emit("close");
    expect(hub.size).toBe(0);
  });
});
