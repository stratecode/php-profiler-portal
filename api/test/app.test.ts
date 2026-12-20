import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { buildApp, type App } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { Store } from "../src/db.js";

const calls: { sql: string; params: Record<string, unknown> }[] = [];
const store: Store = {
  async query(sql, params = {}) {
    calls.push({ sql, params });
    return [];
  },
  ping: async () => true,
  close: async () => {},
};

let app: App;
let port: number;
beforeAll(async () => {
  process.env.LOG_LEVEL = "silent";
  app = await buildApp({ ...loadConfig({}), ingestToken: "t" }, store);
  await app.server.listen({ port: 0, host: "127.0.0.1" });
  port = (app.server.server.address() as { port: number }).port;
});
afterAll(() => app.server.close());

describe("api", () => {
  it("health", async () => {
    const r = await app.server.inject("/api/health");
    expect(r.statusCode).toBe(200);
    expect(r.json().status).toBe("ok");
  });
  it("validates ranges and unknown request ids", async () => {
    expect((await app.server.inject("/api/overview?range=2y")).statusCode).toBe(400);
    expect((await app.server.inject("/api/requests/detail?rid=nope")).statusCode).toBe(404);
  });
  it("passes user input as bound parameters, never inline", async () => {
    calls.length = 0;
    await app.server.inject({ url: "/api/functions", query: { app: "x' OR 1=1 --", q: "'; DROP TABLE x" } });
    expect(calls[0]!.params.app).toBe("x' OR 1=1 --");
    expect(calls[0]!.sql).not.toContain("DROP");
    expect(calls[0]!.sql).not.toContain("1=1");
  });
  it("timeline answers on empty data and binds the request id", async () => {
    calls.length = 0;
    const r = (await app.server.inject({ url: "/api/requests/timeline", query: { rid: "h:1:1:0' OR 1=1 --" } })).json();
    expect(r).toEqual({ expected: 0, truncated: false, calls: [] });
    expect(calls[0]!.params.rid).toContain("OR 1=1");
    expect(calls[0]!.sql).not.toContain("1=1");
    expect((await app.server.inject("/api/requests/timeline")).statusCode).toBe(400);
  });
  it("breakdown and classes bind scope filters as parameters and answer on empty data", async () => {
    calls.length = 0;
    const b = (await app.server.inject({ url: "/api/breakdown", query: { route: "/x' OR 1=1 --", method: "GET" } })).json();
    expect(b.total_ns).toBe(0);
    expect(b.categories.map((c: { key: string }) => c.key)).toEqual(["db", "http", "io", "compile", "wait", "php"]);
    expect(calls[0]!.params.route).toBe("/x' OR 1=1 --");
    expect(calls[0]!.sql).not.toContain("1=1");
    expect(calls[0]!.sql).toContain("multiIf(");
    const g = (await app.server.inject({ url: "/api/classes", query: { rid: "h:1:1:0" } })).json();
    expect(g).toMatchObject({ total_ns: 0, nodes: [], edges: [] });
    expect((await app.server.inject("/api/breakdown/routes?limit=0")).statusCode).toBe(400);
    expect((await app.server.inject("/api/breakdown/routes")).json()).toEqual({ routes: [] });
  });
  it("filters requests by fatal kind through a bound parameter and rejects unknown kinds", async () => {
    calls.length = 0;
    expect((await app.server.inject("/api/requests?error=oom&sort=mem")).statusCode).toBe(200);
    expect(calls[0]!.params.err).toBe("oom");
    expect(calls.at(-1)!.sql).toContain("ORDER BY mem_peak_real_bytes DESC");
    expect((await app.server.inject("/api/requests?error=x")).statusCode).toBe(400);
    expect((await app.server.inject("/api/requests?sort=evil")).statusCode).toBe(400);
  });
  it("sql and io endpoints bind input as parameters, validate enums and answer on empty data", async () => {
    calls.length = 0;
    const evil = "x' OR 1=1 --";
    expect((await app.server.inject({ url: "/api/sql", query: { q: evil, kind: "exec", sort: "calls", repeated: "1" } })).json()).toEqual({ queries: [] });
    expect(calls[0]!.params).toMatchObject({ q: evil, kind: "exec", rep: "1" });
    expect(calls[0]!.sql).not.toContain("1=1");
    expect(calls[0]!.sql).toContain("ORDER BY x_calls DESC");
    expect((await app.server.inject("/api/sql?sort=evil")).statusCode).toBe(400);
    expect((await app.server.inject("/api/sql?kind=drop")).statusCode).toBe(400);
    expect((await app.server.inject("/api/sql/detail")).statusCode).toBe(400);
    calls.length = 0;
    const d = (await app.server.inject({ url: "/api/sql/detail", query: { sql: evil, kind: "execute" } })).json();
    expect(d.summary).toMatchObject({ calls: 0, requests: 0 });
    expect(calls[0]!.params.sql).toBe(evil);
    expect(calls[0]!.sql).not.toContain("1=1");
    calls.length = 0;
    expect((await app.server.inject({ url: "/api/io", query: { kind: "http", q: evil } })).json()).toEqual({ targets: [], functions: [] });
    expect(calls[0]!.params).toMatchObject({ kind: "http", q: evil });
    expect((await app.server.inject("/api/io?kind=tape")).statusCode).toBe(400);
    expect((await app.server.inject("/api/io?sort=evil")).statusCode).toBe(400);
  });
  it("overview fills empty buckets", async () => {
    const r = (await app.server.inject("/api/overview?range=15m")).json();
    expect(r.series.length).toBeGreaterThan(10);
    expect(r.series.every((s: { requests: number }) => s.requests === 0)).toBe(true);
  });
  it("rejects live events without the token, broadcasts with it (filtered by app)", async () => {
    const ev = { ts: "2026-01-01T00:00:00Z", app: "a", host: "h", pid: 1, req: 1, rid: "h:1:1:0", wall_ns: 5, datagrams: 1 };
    const body = JSON.stringify(ev) + "\n" + JSON.stringify({ ...ev, app: "b" }) + "\nnot json\n";
    const post = (token: string) =>
      fetch(`http://127.0.0.1:${port}/internal/events`, { method: "POST", headers: { "x-ingest-token": token, "content-type": "application/x-ndjson" }, body });
    expect((await post("bad")).status).toBe(401);

    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/ws?app=a`);
    const got: any[] = [];
    ws.on("message", (m) => got.push(JSON.parse(String(m))));
    await new Promise((res) => ws.on("open", res));
    await new Promise((res) => setTimeout(res, 50));
    const r = await post("t");
    expect(await r.json()).toEqual({ accepted: 2 });
    await new Promise((res) => setTimeout(res, 100));
    ws.close();
    expect(got.map((g) => g.type)).toEqual(["hello", "request"]);
    expect(got[1].data.app).toBe("a");
  });
});
