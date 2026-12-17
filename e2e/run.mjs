// End-to-end: UDP datagram -> Vector -> ClickHouse -> API (REST + WebSocket).
// Needs a running stack (docker compose up -d --wait). Exits non-zero on the first failed check.
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

const API = process.env.API_URL ?? "http://127.0.0.1:3000";
const UI = process.env.UI_URL ?? "http://127.0.0.1:8080";
const UDP = process.env.UDP_TARGET ?? "127.0.0.1:9000";
export const SUFFIX = process.env.E2E_SUFFIX ?? `-${Date.now()}`;
export const APP = `e2e-app${SUFFIX}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = async (path) => {
  const r = await fetch(`${API}/api${path}`);
  assert.equal(r.status, 200, `${path} -> ${r.status} ${await r.clone().text()}`);
  return r.json();
};
async function until(label, fn, ms = 30_000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { const v = await fn(); if (v) return v; } catch (e) { last = e; }
    await sleep(300);
  }
  throw new Error(`timeout waiting for ${label}${last ? `: ${last.message}` : ""}`);
}
const ok = (m) => console.log(`  ok  ${m}`);

console.log(`e2e run ${APP}`);
await until("api health", async () => (await get("/health")).status === "ok");

// Live feed first, so no event can be missed. Once through the API, once through the UI's nginx proxy.
const listen = (base, app) => {
  const events = [];
  const ws = new WebSocket(`${base.replace("http", "ws")}/api/ws?app=${encodeURIComponent(app)}`);
  ws.onmessage = (m) => events.push(JSON.parse(m.data));
  return { ws, events, ready: new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("ws error " + base)); }) };
};
const direct = listen(API, APP);
const proxied = listen(UI, APP);
await Promise.all([direct.ready, proxied.ready]);

const out = execFileSync("python3", ["../tools/send-sample.py", "--fixture", "--drop-fixture", "--suffix", SUFFIX, "--target", UDP], { encoding: "utf8" });
ok(`sent fixture datagrams: ${out.trim().split("\n").join(" ")}`);

// 1. live: 3 request events on both sockets
for (const [name, l] of [["api", direct], ["ui proxy", proxied]]) {
  await until(`${name} websocket events`, () => l.events.filter((e) => e.type === "request").length === 3);
  const reqs = l.events.filter((e) => e.type === "request").map((e) => e.data);
  assert.deepEqual(reqs.map((r) => r.wall_ns).sort((a, b) => a - b), [100000, 200000, 300000]);
  assert.ok(reqs.every((r) => r.app === APP && r.datagrams === 1));
  ok(`websocket via ${name}: 3 live requests, filtered by app`);
}

// 2. storage + queries (exact numbers: every sample is exact, nothing is sampled)
const q = `app=${encodeURIComponent(APP)}&range=15m`;
const ov = await until("stored requests", async () => {
  const o = await get(`/overview?${q}`);
  return o.kpi.requests === 3 && o.kpi.stacks === 12 ? o : null;
});
assert.equal(ov.kpi.p50_ns, 200000);
assert.equal(ov.kpi.max_ns, 300000);
assert.equal(ov.kpi.datagrams_lost, 0);
assert.equal(ov.series.reduce((a, s) => a + s.requests, 0), 3);
ok("overview: 3 requests, p50=200µs, max=300µs, 0 datagrams lost, series sums to 3");

const fns = Object.fromEntries((await get(`/functions?${q}`)).functions.map((f) => [f.name, f]));
assert.deepEqual([fns["{main}"].self_ns, fns["{main}"].incl_ns], [240000, 600000]);
assert.deepEqual([fns.a.self_ns, fns.a.incl_ns], [180000, 300000]);
assert.deepEqual([fns.b.self_ns, fns.b.incl_ns], [180000, 180000]);
assert.equal(fns.b.requests, 3);
ok("functions: self/inclusive times match the fixture exactly");

const det = await get(`/functions/detail?${q}&name=b`);
assert.deepEqual(det.callers.map((c) => [c.name, c.ns]), [["a", 120000], ["{main}", 60000]]);
assert.equal(det.slowest_requests.length, 3);
ok("function detail: callers a=120µs, {main}=60µs");

const flame = (await get(`/flame?${q}`)).flame;
assert.equal(flame.value, 600000);
ok("aggregate flame graph root = 600µs");

const list = await get(`/requests?${q}&sort=wall_ns`);
assert.deepEqual(list.requests.map((r) => r.wall_ns), [300000, 200000, 100000]);
assert.ok(list.requests.every((r) => r.datagrams_received === 1));
const one = await get(`/requests/detail?rid=${encodeURIComponent(list.requests[0].rid)}`);
assert.equal(one.flame.value, 300000);
assert.equal(one.request.wall_ns, 300000);
ok("request list sorted by wall time; request detail flame == wall time");

// 3. datagram loss accounting (the lossy request sends 2 of its 3 stack datagrams)
const lossy = await until("lossy request", async () => {
  const o = await get(`/overview?app=${encodeURIComponent(APP + "-lossy")}&range=15m`);
  return o.kpi.requests === 1 && o.kpi.datagrams_received === 2 ? o : null;
});
assert.equal(lossy.kpi.datagrams_expected, 3);
assert.equal(lossy.kpi.datagrams_lost, 1);
ok("loss accounting: 3 expected, 2 received, 1 lost");

// 4. validation + safety
assert.equal((await fetch(`${API}/api/overview?range=nope`)).status, 400);
assert.equal((await fetch(`${API}/internal/events`, { method: "POST", body: "{}" })).status, 401);
const inj = await fetch(`${API}/api/functions?app=${encodeURIComponent("x' OR 1=1 --")}&range=15m`);
assert.equal((await inj.json()).functions.length, 0);
assert.equal((await (await fetch(`${UI}/api/health`)).json()).status, "ok");
ok("bad range -> 400, missing ingest token -> 401, SQL-injection string matches nothing, UI proxy serves /api");

direct.ws.close(); proxied.ws.close();
console.log("API/WebSocket e2e: PASS");
