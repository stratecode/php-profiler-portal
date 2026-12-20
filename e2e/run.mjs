// End-to-end: UDP datagram -> Vector -> ClickHouse -> API (REST + WebSocket).
// Needs a running stack (docker compose up -d --wait). Exits non-zero on the first failed check.
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import net from "node:net";

const API = process.env.API_URL ?? "http://127.0.0.1:3000";
const UI = process.env.UI_URL ?? "http://127.0.0.1:8080";
const UDP = process.env.UDP_TARGET ?? "127.0.0.1:9000";
const TCP = (process.env.TCP_TARGET ?? "127.0.0.1:9001").split(":");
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

// 4. HTTP context: grouping by route, errors, filters, and what is stored per request
assert.deepEqual([ov.kpi.http_requests, ov.kpi.errors_5xx, ov.kpi.errors_4xx], [3, 1, 0]);
const routes = (await get(`/routes?${q}`)).routes;
assert.equal(routes.length, 1, JSON.stringify(routes));
assert.deepEqual(
  [routes[0].method, routes[0].route, routes[0].requests, routes[0].errors_5xx, routes[0].from_template],
  ["GET", "/orders/{id}", 3, 1, false], // template once, then ids normalised to the same key
);
assert.ok(Math.abs(routes[0].error_rate - 1 / 3) < 1e-9);
ok("routes: /orders/10 (template) + /orders/11,/orders/12 (normalised) are one call, 1 of 3 is a 5xx");

const rd = await get(`/routes/detail?${q}&method=GET&route=${encodeURIComponent("/orders/{id}")}`);
assert.deepEqual(rd.statuses.map((x) => [x.status, x.requests]), [[200, 2], [500, 1]]);
assert.equal(rd.paths.length, 3);
assert.deepEqual(rd.query_keys, [{ key: "page", requests: 1 }]);
assert.equal(rd.errors.length, 1);
assert.equal(rd.errors[0].path, "/orders/12");
assert.equal(rd.series.reduce((a, x) => a + x.requests, 0), 3);
assert.equal(rd.series.reduce((a, x) => a + x.errors, 0), 1);
ok("route detail: status split 200x2/500x1, 3 concrete paths, query key, latest 5xx, series sums");

const cnt = async (extra) => (await get(`/requests?${q}&${extra}`)).total;
assert.deepEqual([await cnt("status=5xx"), await cnt("status=200"), await cnt("method=POST"), await cnt("status=4xx"), await cnt("route=" + encodeURIComponent("/orders/{id}"))], [1, 2, 0, 0, 3]);
ok("request filters: status class, exact status, method and route");

const withHeaders = (await get(`/requests?${q}&sort=wall_ns&limit=50`)).requests.find((r) => r.wall_ns === 100000);
const hd = (await get(`/requests/detail?rid=${encodeURIComponent(withHeaders.rid)}`)).request;
assert.deepEqual(
  [hd.http_method, hd.http_path, hd.http_route, hd.http_status, hd.http_bytes, hd.http_host, hd.http_query_keys, hd.http_headers],
  ["GET", "/orders/10", "/orders/{id}", 200, 120, "e2e.test", ["page"], { "x-request-id": "a-1" }],
);
const lossyOv = await get(`/overview?app=${encodeURIComponent(APP + "-lossy")}&range=15m`);
assert.equal(lossyOv.kpi.http_requests, 0); // no `http` key (CLI) is stored as a non-HTTP request
ok("request detail keeps method/path/route/status/size/host/query keys/headers; CLI request has no HTTP data");

// The extension's own sample (NDJSON), sent over TCP exactly as `php_profiler.stream=tcp://…` does.
const TCP_APP = `${APP}-tcp`;
const lines = readFileSync(new URL("./fixtures/sample-http-request.ndjson", import.meta.url), "utf8").trim().split("\n").map((l) => {
  const m = JSON.parse(l);
  return JSON.stringify({ ...m, app: TCP_APP, ts_ms: Date.now() });
});
await new Promise((res, rej) => {
  const sock = net.connect(Number(TCP[1]), TCP[0], () => sock.end(lines.join("\n") + "\n", res));
  sock.on("error", rej);
});
const tq = `app=${encodeURIComponent(TCP_APP)}&range=15m`;
const tov = await until("tcp request", async () => {
  const o = await get(`/overview?${tq}`);
  return o.kpi.requests === 1 ? o : null;
});
assert.deepEqual([tov.kpi.datagrams_expected, tov.kpi.datagrams_received, tov.kpi.datagrams_lost], [1, 1, 0]);
const tr = (await get(`/routes?${tq}`)).routes[0];
assert.deepEqual([tr.method, tr.route, tr.errors_5xx, tr.from_template, tr.avg_bytes], ["POST", "/orders/{id}", 1, true, 3]);
const tdet = (await get(`/requests/detail?rid=${encodeURIComponent((await get(`/requests?${tq}`)).requests[0].rid)}`)).request;
assert.deepEqual([tdet.http_query_keys, tdet.http_headers, tdet.wall_ns, tdet.http_host], [["token", "page"], { "x-request-id": "r-1" }, 1423909, "127.0.0.1:8765"]);
ok("extension sample over TCP (NDJSON): stored, 0 datagrams lost, POST /orders/{id} 500 with query keys and header");

// 4a. memory and fatals: the extension's own sample (200, out-of-memory 500, uncaught-exception 500) over TCP
const MEM_APP = `e2e-mem${SUFFIX}`;
const memTs = Date.now();
const memLines = readFileSync(new URL("./fixtures/sample-memory-request.ndjson", import.meta.url), "utf8").trim().split("\n").map((l) =>
  JSON.stringify({ ...JSON.parse(l), app: MEM_APP, ts_ms: memTs }));
await new Promise((res, rej) => {
  const sock = net.connect(Number(TCP[1]), TCP[0], () => sock.end(memLines.join("\n") + "\n", res));
  sock.on("error", rej);
});
const mq = `app=${encodeURIComponent(MEM_APP)}&range=15m`;
const mov = await until("memory requests", async () => {
  const o = await get(`/overview?${mq}`);
  return o.kpi.requests === 3 ? o : null;
});
const MB = 1 << 20;
assert.deepEqual([mov.kpi.mem_requests, mov.kpi.fatals, mov.kpi.ooms, mov.kpi.mem_max_bytes], [3, 2, 1, 64 * MB]);
assert.equal(mov.kpi.mem_max_ratio, 1);
assert.ok(mov.series.some((s) => s.ooms === 1 && s.mem_p95_bytes > 0));
const oomList = (await get(`/requests?${mq}&error=oom`)).requests;
assert.equal(oomList.length, 1);
assert.deepEqual([oomList[0].mem_peak_real_bytes, oomList[0].mem_limit_bytes, oomList[0].error_oom, oomList[0].http_status], [64 * MB, 64 * MB, 1, 500]);
assert.equal((await get(`/requests?${mq}&error=fatal`)).requests.length, 2);
assert.equal((await get(`/requests?${mq}&sort=mem`)).requests[0].rid, oomList[0].rid);
const oomDetail = (await get(`/requests/detail?rid=${encodeURIComponent(oomList[0].rid)}`)).request;
assert.deepEqual([oomDetail.mem_peak_bytes, oomDetail.mem_usage_bytes, oomDetail.mem_rss_bytes, oomDetail.error_type, oomDetail.error_file, oomDetail.error_line],
  [34227728, 34220152, 70176768, "E_ERROR", "/app/r.php", 6]);
assert.match(oomDetail.error_message, /^Allowed memory size of 67108864 bytes exhausted/);
const memRoute = (await get(`/routes?${mq}`)).routes[0];
assert.deepEqual([memRoute.route, memRoute.requests, memRoute.errors_5xx, memRoute.ooms, memRoute.mem_max_bytes], ["/reports/{id}", 3, 2, 1, 64 * MB]);
const memRd = await get(`/routes/detail?${mq}&route=${encodeURIComponent("/reports/{id}")}&method=GET`);
assert.deepEqual([memRd.summary.ooms, memRd.summary.fatals, memRd.summary.mem_requests], [1, 2, 3]);
assert.equal(memRd.errors.filter((e) => e.error_oom === 1).length, 1);
assert.equal(memRd.errors.filter((e) => e.error_type === "E_ERROR").length, 2);
ok("memory: extension sample over TCP -> peak/limit/rss stored, OOM 500 recognised (1 of 2 fatals), filters, sort by memory, route stats");

// 4a2. SQL and I/O: the extension's sample (PDO + curl + files) over TCP
const SQL_APP = `e2e-sql${SUFFIX}`;
const sqlTs = Date.now();
const sqlLines = readFileSync(new URL("./fixtures/sample-sql-io-request.ndjson", import.meta.url), "utf8").trim().split("\n").map((l) =>
  JSON.stringify({ ...JSON.parse(l), app: SQL_APP, ts_ms: sqlTs }));
await new Promise((res, rej) => {
  const sock = net.connect(Number(TCP[1]), TCP[0], () => sock.end(sqlLines.join("\n") + "\n", res));
  sock.on("error", rej);
});
const sq = `app=${encodeURIComponent(SQL_APP)}&range=15m`;
const sov = await until("sql/io request", async () => {
  const o = await get(`/overview?${sq}`);
  return o.kpi.requests === 1 && o.kpi.sql_calls > 0 ? o : null;
});
assert.deepEqual([sov.kpi.sql_calls, sov.kpi.sql_time_ns, sov.kpi.sql_requests, sov.kpi.n1_requests], [9, 224768, 1, 1]);
assert.deepEqual([sov.kpi.io_calls, sov.kpi.io_errors, sov.kpi.io_time_ns, sov.kpi.io_requests], [6, 1, 3805503, 1]);
const sqls = (await until("sql rows", async () => {
  const r = await get(`/sql?${sq}`);
  return r.queries.length === 4 ? r : null;
})).queries;
const ins = sqls.find((x) => x.kind === "execute");
assert.deepEqual([ins.sql, ins.calls, ins.total_ns, ins.max_ns, ins.repeated_requests, ins.max_calls_per_request], ["INSERT INTO t VALUES (?, ?)", 6, 20837, 10193, 1, 6]);
assert.equal(sqls[0].kind, "exec"); // heaviest first: CREATE TABLE 182272 ns
assert.equal((await get(`/sql?${sq}&repeated=1`)).queries.length, 1);
assert.equal((await get(`/sql?${sq}&kind=query`)).queries.length, 1);
assert.equal((await get(`/sql?${sq}&q=create`)).queries.length, 1);
const sd = await get(`/sql/detail?${sq}&sql=${encodeURIComponent("INSERT INTO t VALUES (?, ?)")}&kind=execute`);
assert.deepEqual([sd.summary.calls, sd.summary.requests, sd.callers[0].function, sd.callers[0].line, sd.callers[0].count, sd.requests.length], [6, 1, "{main}", 8, 6, 1]);
const io = await until("io rows", async () => {
  const r = await get(`/io?${sq}&kind=http`);
  return r.targets.length === 4 ? r : null;
});
assert.equal(io.targets[0].target, "http://127.0.0.1:18091/a");
const refused = io.targets.find((x) => x.target.endsWith("/refused"));
assert.deepEqual([refused.calls, refused.errors], [1, 1]);
const curl = io.functions.find((x) => x.function === "curl_exec");
assert.deepEqual([curl.calls, curl.errors, curl.time_ns, curl.bytes_read], [4, 1, 3648162, 6]);
const files = (await get(`/io?${sq}&kind=file`)).targets;
assert.deepEqual([files.length, files[0].target, files[0].calls, files[0].bytes_written], [1, "/tmp/pp_stream_io_10104", 2, 5]);
const sqlReq = (await get(`/requests?${sq}`)).requests[0];
assert.deepEqual([sqlReq.sql_calls, sqlReq.sql_time_ns, sqlReq.io_calls, sqlReq.io_time_ns], [9, 224768, 6, 3805503]);
const sqlDetail = await get(`/requests/detail?rid=${encodeURIComponent(sqlReq.rid)}`);
assert.deepEqual([sqlDetail.request.io_bytes_read, sqlDetail.request.io_bytes_written, sqlDetail.request.sql_messages, sqlDetail.request.io_messages], [6, 5, 1, 1]);
assert.equal(sqlDetail.queries.length, 4);
assert.equal(sqlDetail.queries.find((x) => x.kind === "prepare").rows, -1);
assert.equal(sqlDetail.io.filter((x) => x.entry === "function").length, 3);
assert.equal(sqlDetail.io.filter((x) => x.entry === "path").length, 5);
const sqlBd = await get(`/breakdown?${sq}`);
assert.ok(sqlBd.categories.find((c) => c.key === "db")?.self_ns > 0, "SQL frames are classed as db");
ok("sql/io: extension sample over TCP -> 4 statements (N+1 flagged), callers, curl/file targets, per-function totals, request totals, SQL frames count as db");

// 4a3. Frames: declaration sites (`symbols`) and the full text of a cut SQL frame
const SYM_APP = `e2e-sym${SUFFIX}`;
const symTs = Date.now();
const symLines = readFileSync(new URL("./fixtures/sample-symbols-request.ndjson", import.meta.url), "utf8").trim().split("\n").map((l) =>
  JSON.stringify({ ...JSON.parse(l), app: SYM_APP, ts_ms: symTs }));
await new Promise((res, rej) => {
  const sock = net.connect(Number(TCP[1]), TCP[0], () => sock.end(symLines.join("\n") + "\n", res));
  sock.on("error", rej);
});
const symq = `app=${encodeURIComponent(SYM_APP)}&range=15m`;
const syms = await until("symbols", async () => {
  const r = await get(`/symbols?app=${encodeURIComponent(SYM_APP)}`);
  return r.symbols.length === 4 ? r.symbols : null;
});
const find = syms.find((x) => x[0] === "Shop\\Orders\\OrderRepository::findWithCustomer");
assert.deepEqual(find.slice(1), ["/var/www/shop/src/Orders.php", 11]);
const cutFrame = (await until("sql frame", async () => {
  const f = await get(`/functions?${symq}&limit=200`);
  return f.functions.find((x) => x.name.startsWith("SQL: SELECT")) ?? null;
})).name;
assert.ok(cutFrame.endsWith("…"), "the extension cuts the frame text");
const fd = await get(`/functions/detail?${symq}&name=${encodeURIComponent(cutFrame)}`);
assert.equal(fd.statements.length, 1);
assert.ok(fd.statements[0].sql.length > cutFrame.length + 100, "the full statement is returned");
assert.match(fd.statements[0].sql, /WHERE `orders`\.`ID_ORDER` IN \(\?\) AND .* LIMIT \?$/);
assert.equal((await get(`/functions/detail?${symq}&name=${encodeURIComponent("Shop\\Orders\\boot")}`)).statements.length, 0);
ok("frames: symbols stored (class::method -> file:line), cut SQL frame resolves to the full statement");

// 4a4. Request timeline: ordered call log of one request (opt-in `timeline` message)
const TL_APP = `e2e-tl${SUFFIX}`;
const tlTs = Date.now();
const tlLines = readFileSync(new URL("./fixtures/sample-timeline-request.ndjson", import.meta.url), "utf8").trim().split("\n").map((l) =>
  JSON.stringify({ ...JSON.parse(l), app: TL_APP, ts_ms: tlTs }));
await new Promise((res, rej) => {
  const sock = net.connect(Number(TCP[1]), TCP[0], () => sock.end(tlLines.join("\n") + "\n", res));
  sock.on("error", rej);
});
const tlq = `app=${encodeURIComponent(TL_APP)}&range=15m`;
const tlReq = await until("timeline request", async () => (await get(`/requests?${tlq}`)).requests[0] ?? null);
const tl = await until("timeline calls", async () => {
  const r = await get(`/requests/timeline?rid=${encodeURIComponent(tlReq.rid)}`);
  return r.calls.length === 19 ? r : null;
});
assert.equal(tl.expected, 19);
assert.equal(tl.truncated, false);
assert.deepEqual(tl.calls.map((c) => c.fn).slice(0, 3), ["{main}", "Shop\\Orders\\boot", "PDO::__construct"]);
assert.ok(tl.calls.every((c, i) => i === 0 || c.start_ns >= tl.calls[i - 1].start_ns), "calls come in execution order");
assert.equal(tl.calls[0].depth, 0);
assert.equal(Math.max(...tl.calls.map((c) => c.depth)), 4);
assert.ok(tl.calls.some((c) => c.fn.startsWith("SQL: SELECT") && c.cat === "db"));
const tlDet = (await get(`/requests/detail?rid=${encodeURIComponent(tlReq.rid)}`)).request;
assert.deepEqual([tlDet.timeline_calls, tlDet.timeline_messages, tlDet.timeline_truncated], [19, 1, 0]);
const noTl = await get(`/requests/timeline?rid=${encodeURIComponent((await get(`/requests?app=${encodeURIComponent(SYM_APP)}&range=15m`)).requests[0].rid)}`);
assert.deepEqual([noTl.calls.length, noTl.expected], [0, 0]);
assert.equal((await fetch(`${API}/api/requests/timeline`)).status, 400);
ok("timeline: extension sample over TCP -> 19 calls in execution order with depth and category, totals on the request, empty for requests without timeline, missing rid -> 400");

// 4b. where the time goes: one request spanning every category, plus the class graph
const CAT_APP = `e2e-cat${SUFFIX}`;
const catOut = JSON.parse(execFileSync("python3", ["../tools/send-sample.py", "--cat-fixture", "--suffix", SUFFIX, "--target", UDP], { encoding: "utf8" }));
assert.equal(catOut.cat_wall_ns, 1_650_000);
const cq = `app=${encodeURIComponent(CAT_APP)}&range=15m`;
const bd = await until("category breakdown", async () => {
  const b = await get(`/breakdown?${cq}`);
  return b.total_ns === 1_650_000 ? b : null;
});
const catNs = Object.fromEntries(bd.categories.map((c) => [c.key, c.self_ns]));
assert.deepEqual(catNs, { db: 600_000, http: 300_000, io: 150_000, compile: 100_000, wait: 50_000, php: 450_000 });
assert.equal(bd.top.db[0].fn, "PDOStatement::execute");
assert.equal(bd.top.http[0].fn, "curl_exec");
const bdRoute = await get(`/breakdown?${cq}&route=${encodeURIComponent("/cat/{id}")}&method=GET`);
assert.equal(bdRoute.total_ns, 1_650_000);
const bdRoutes = (await get(`/breakdown/routes?${cq}`)).routes;
assert.deepEqual([bdRoutes[0].method, bdRoutes[0].route, bdRoutes[0].total_ns], ["GET", "/cat/{id}", 1_650_000]);
const catRid = (await get(`/requests?${cq}`)).requests[0].rid;
assert.equal((await get(`/breakdown?rid=${encodeURIComponent(catRid)}`)).total_ns, 1_650_000);
const cg = await get(`/classes?${cq}`);
const cn = Object.fromEntries(cg.nodes.map((n) => [n.name, n]));
assert.equal(cn.PDOStatement.category, "db");
assert.equal(cn.curl_exec.category, "http"); // waiting built-ins stay visible as their own node
assert.equal(cn.curl_exec.self_ns, 300_000);
assert.equal(cn.Ctl.incl_ns, 1_550_000);
const edge = (f, t) => cg.edges.find((e) => e.from === f && e.to === t);
assert.equal(edge("Repo", "PDOStatement").ns, 600_000);
assert.equal(edge("Ctl", "Gw").ns, 350_000);
assert.equal(edge("{main}", "Ctl").ns, 1_550_000);
ok("breakdown: db 600µs / http 300µs / io 150µs / compile 100µs / sleep 50µs / php 450µs (request, route and app scope); class graph edges carry the right time");

// 4c. live filters, applied by the server: URL, HTTP method, class or method (call paths), changed on the fly
const LIVE_APP = `e2e-cat${SUFFIX}-live`;
const lf = (extra) => {
  const events = [];
  const ws = new WebSocket(`${API.replace("http", "ws")}/api/ws?${new URLSearchParams({ app: LIVE_APP, ...extra })}`);
  ws.onmessage = (m) => events.push(JSON.parse(m.data));
  return { ws, events, ready: new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("ws error")); }) };
};
const fUrl = lf({ url: "/CAT/" }), fFn = lf({ fn: "pdostatement::execute" }), fMiss = lf({ fn: "NoSuchClass" }), fPost = lf({ method: "post" });
const fAnd = lf({ url: "cat", fn: "curl_exec", status: "2xx" }), fStatus = lf({ status: "5xx" });
await Promise.all([fUrl, fFn, fMiss, fPost, fAnd, fStatus].map((l) => l.ready));
const sendCat = () => execFileSync("python3", ["../tools/send-sample.py", "--cat-fixture", "--suffix=" + SUFFIX + "-live", "--target", UDP]);
sendCat();
const rids = (l) => l.events.filter((e) => e.type === "request").map((e) => e.data.rid);
await until("url filter", () => rids(fUrl).length === 1);
await until("class/method filter", () => rids(fFn).length === 1);
await until("combined filter", () => rids(fAnd).length === 1);
await new Promise((r) => setTimeout(r, 4000)); // misses are decided once every datagram is stored
assert.deepEqual([rids(fMiss).length, rids(fPost).length, rids(fStatus).length], [0, 0, 0]);
assert.equal(rids(fUrl)[0], rids(fFn)[0]);
// change filters on the fly: the silent sockets now ask for what the next request contains
fMiss.ws.send(JSON.stringify({ type: "filter", filter: { app: LIVE_APP, fn: "Gw::call" } }));
fPost.ws.send(JSON.stringify({ type: "filter", filter: { app: LIVE_APP, method: "get", status: "200" } }));
await until("filter ack", () => fMiss.events.some((e) => e.type === "filter") && fPost.events.some((e) => e.type === "filter"));
await new Promise((r) => setTimeout(r, 1100)); // distinct ts_ms -> distinct rid
sendCat();
await until("filter changed on the fly", () => rids(fMiss).length === 1 && rids(fPost).length === 1);
assert.equal(rids(fUrl).length, 2);
for (const l of [fUrl, fFn, fMiss, fPost, fAnd, fStatus]) l.ws.close();
ok("live filters: url / class+method / method / status / combined, applied server-side; filters change on the fly; non-matching requests are never sent");

// 5. validation + safety
assert.equal((await fetch(`${API}/api/overview?range=nope`)).status, 400);
assert.equal((await fetch(`${API}/internal/events`, { method: "POST", body: "{}" })).status, 401);
const inj = await fetch(`${API}/api/functions?app=${encodeURIComponent("x' OR 1=1 --")}&range=15m`);
assert.equal((await inj.json()).functions.length, 0);
assert.equal((await (await fetch(`${UI}/api/health`)).json()).status, "ok");
ok("bad range -> 400, missing ingest token -> 401, SQL-injection string matches nothing, UI proxy serves /api");

direct.ws.close(); proxied.ws.close();
console.log("API/WebSocket e2e: PASS");
