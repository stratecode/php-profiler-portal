// Browser e2e against the running stack. Run after run.mjs (reuses its app name via E2E_SUFFIX).
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const UI = process.env.UI_URL ?? "http://127.0.0.1:8080";
const SUFFIX = process.env.E2E_SUFFIX;
assert.ok(SUFFIX, "set E2E_SUFFIX to the suffix used by run.mjs (e2e/run.sh does this)");
const APP = `e2e-app${SUFFIX}`;
mkdirSync("../e2e-artifacts", { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
const step = (m) => console.log(`  ok  ${m}`);

await page.goto(UI);
await page.waitForFunction(() => document.querySelector('[data-testid="live-dot"]')?.classList.contains("on"));
step("live indicator turns green (WebSocket connected through nginx)");

await page.selectOption('[data-testid="range-select"]', "15m");
await page.waitForFunction((a) => [...document.querySelectorAll('[data-testid="app-select"] option')].some((o) => o.value === a), APP);
await page.selectOption('[data-testid="app-select"]', APP);
await page.waitForFunction(() => document.querySelector('[data-testid="kpi-requests"] .val')?.textContent === "3");
assert.equal(await page.textContent('[data-testid="kpi-p50"] .val'), "200.0 µs");
assert.equal(await page.textContent('[data-testid="kpi-datagram-loss"] .val'), "0.0%");
assert.ok((await page.locator('[data-testid="fn-table"] tbody tr').count()) >= 3);
await page.screenshot({ path: "../e2e-artifacts/dashboard.png" });
step("dashboard: 3 requests, p50 200.0 µs, 0.0% loss, hottest functions listed");

await page.click('nav a[href="/requests"]');
await page.waitForURL("**/requests");
await page.waitForFunction(() => document.querySelectorAll('[data-testid="req-table"] tbody tr a').length === 3);
await page.locator('[data-testid="req-table"] tbody tr a').first().click();
await page.waitForSelector('[data-testid="flame"] svg g');
assert.ok((await page.locator('[data-testid="flame"] svg g').count()) >= 4);
await page.hover('[data-testid="flame"] svg g >> nth=1');
assert.match(await page.textContent('[data-testid="flame-info"]'), /inclusive/);
await page.screenshot({ path: "../e2e-artifacts/request.png" });
step("requests list -> request detail: flame graph with >= 4 frames and hover details");

await page.click('nav a[href="/routes"]');
await page.waitForFunction(() => document.querySelectorAll('[data-testid="routes-table"] tbody tr a').length === 1);
assert.match(await page.textContent('[data-testid="routes-table"] tbody tr'), /GET \/orders\/\{id\}.*3.*1 \(33\.3%\)/);
await page.screenshot({ path: "../e2e-artifacts/routes.png" });
await page.locator('[data-testid="routes-table"] tbody tr a').first().click();
await page.waitForSelector('[data-testid="route-errors"] a');
assert.equal(await page.locator('[data-testid="status-table"] tbody tr').count(), 2);
assert.match(await page.textContent('[data-testid="route-errors"]'), /\/orders\/12/);
await page.screenshot({ path: "../e2e-artifacts/route.png" });
step("HTTP calls: /orders/{id} grouped (3 requests, 33.3% 5xx) -> route detail with status split and latest 5xx");

await page.click('nav a[href="/requests"]');
await page.waitForURL("**/requests");
await page.selectOption('[data-testid="status-filter"]', "5xx");
await page.waitForFunction(() => document.querySelectorAll('[data-testid="req-table"] tbody tr a').length === 1);
assert.equal(await page.textContent('[data-testid="req-table"] tbody tr [data-testid="real-url"]'), "/orders/12"); // under the grouped route
await page.locator('[data-testid="req-table"] tbody tr a').first().click();
await page.waitForSelector('[data-testid="http-meta"]');
assert.match(await page.textContent('[data-testid="http-meta"]'), /500.*GET.*\/orders\/12/s);
await page.screenshot({ path: "../e2e-artifacts/request-http.png" });
step("requests filtered by 5xx -> request detail shows the HTTP block");

// Memory and out-of-memory fatals (extension sample sent by run.mjs)
const MEM = `e2e-mem${SUFFIX}`;
await page.waitForFunction((a) => [...document.querySelectorAll('[data-testid="app-select"] option')].some((o) => o.value === a), MEM);
await page.click('nav a[href="/"]');
await page.selectOption('[data-testid="app-select"]', MEM);
await page.waitForFunction(() => document.querySelector('[data-testid="kpi-out-of-memory"] .val')?.textContent === "1");
assert.match(await page.textContent('[data-testid="kpi-memory-p95"]'), /64\.0 MiB.*100\.0% of limit/s);
await page.waitForSelector('[data-testid="hungry"] [data-testid="oom-chip"]');
await page.screenshot({ path: "../e2e-artifacts/dashboard-memory.png" });
await page.click('nav a[href="/requests"]');
await page.selectOption('[data-testid="error-filter"]', "oom");
await page.waitForFunction(() => document.querySelectorAll('[data-testid="req-table"] tbody tr a').length === 1);
assert.match(await page.textContent('[data-testid="req-table"] tbody tr'), /OOM.*64\.0 MiB/s);
await page.locator('[data-testid="req-table"] tbody tr a').first().click();
await page.waitForSelector('[data-testid="fatal-meta"]');
assert.match(await page.textContent('[data-testid="fatal-meta"]'), /Out of memory.*\/app\/r\.php:6.*Allowed memory size of 67108864 bytes exhausted/s);
assert.match(await page.textContent('[data-testid="mem-meta"]'), /peak \(real\) 64\.0 MiB of 64\.0 MiB \(100\.0%\).*RSS 66\.9 MiB/s);
await page.screenshot({ path: "../e2e-artifacts/request-oom.png" });
step("memory: dashboard KPIs (p95 64.0 MiB at 100% of limit, 1 OOM), OOM filter, request detail with fatal message and memory bar");

// SQL and I/O (extension sample sent by run.mjs)
const SQLAPP = `e2e-sql${SUFFIX}`;
await page.waitForFunction((a) => [...document.querySelectorAll('[data-testid="app-select"] option')].some((o) => o.value === a), SQLAPP);
await page.click('nav a[href="/"]');
await page.selectOption('[data-testid="app-select"]', SQLAPP);
await page.waitForFunction(() => document.querySelector('[data-testid="kpi-n-1-suspects"] .val')?.textContent === "1");
assert.match(await page.textContent('[data-testid="kpi-sql-queries"]'), /9/);
await page.waitForSelector('[data-testid="top-sql"] tbody tr');
await page.waitForSelector('[data-testid="top-http"] tbody tr');
await page.screenshot({ path: "../e2e-artifacts/dashboard-sql-io.png" });
await page.click('nav a[href="/queries"]');
await page.waitForFunction(() => document.querySelectorAll('[data-testid="sql-table"] tbody tr').length === 4);
await page.check('[data-testid="sql-n1"]');
await page.waitForFunction(() => document.querySelectorAll('[data-testid="sql-table"] tbody tr').length === 1);
await page.screenshot({ path: "../e2e-artifacts/queries.png" });
await page.click('[data-testid="sql-table"] tbody tr a');
await page.waitForSelector('[data-testid="sql-summary"]');
assert.match(await page.textContent('[data-testid="sql-summary"]'), /6.*calls in.*1.*requests.*N\+1 in 1 requests \(max 6/s);
assert.match(await page.textContent('[data-testid="sql-callers"]'), /\{main\}.*8.*6/s);
step("sql: dashboard KPIs and panels, Queries list with N+1 filter, statement detail with callers");
await page.click('nav a[href="/io"]');
await page.waitForFunction(() => document.querySelectorAll('[data-testid="io-table"] tbody tr').length === 4);
assert.match(await page.textContent('[data-testid="io-table"]'), /127\.0\.0\.1:1\/refused/);
await page.click('[data-testid="tab-file"]');
await page.waitForFunction(() => document.querySelector('[data-testid="io-table"] tbody')?.textContent?.includes("/tmp/pp_stream_io_10104"));
assert.match(await page.textContent('[data-testid="io-functions"]'), /curl_exec.*file_put_contents/s);
await page.screenshot({ path: "../e2e-artifacts/io.png" });
await page.click('nav a[href="/requests"]');
await page.waitForFunction(() => document.querySelector('[data-testid="sql-cell"]')?.textContent?.includes("9"));
await page.locator('[data-testid="req-table"] tbody tr a').first().click();
await page.waitForSelector('[data-testid="req-sql"] [data-testid="n1-chip"]');
assert.match(await page.textContent('[data-testid="req-io"]'), /6 operations.*1 failed.*6 B read.*5 B written/s);
assert.match(await page.textContent('[data-testid="req-io-paths"]'), /127\.0\.0\.1:18091\/a/);
await page.screenshot({ path: "../e2e-artifacts/request-sql-io.png", fullPage: true });
step("io: external HTTP and files tabs, per-function totals, request detail with SQL (N+1 chip) and I/O panels");

// Frames: class + method + file + line, and the full text of a cut SQL statement
const SYM = `e2e-sym${SUFFIX}`;
await page.waitForFunction((a) => [...document.querySelectorAll('[data-testid="app-select"] option')].some((o) => o.value === a), SYM);
await page.selectOption('[data-testid="app-select"]', SYM);
await page.click('nav a[href="/functions"]');
await page.waitForFunction(() => document.querySelectorAll('[data-testid="fn-table"] [data-testid="frame"]').length >= 4);
const repoRow = page.locator('[data-testid="fn-table"] tbody tr', { hasText: "OrderRepository" }).filter({ hasText: "findWithCustomer" });
assert.match(await repoRow.first().textContent(), /Shop\\Orders\\.*OrderRepository::findWithCustomer.*…\/shop\/src\/Orders\.php:11/s);
assert.match(await page.locator('[data-testid="fn-table"] tbody tr', { hasText: "PDO::exec" }).first().textContent(), /internal/);
await page.screenshot({ path: "../e2e-artifacts/functions-frames.png" });
await page.locator('[data-testid="fn-table"] tbody tr a', { hasText: "SELECT `orders`" }).first().click();
await page.waitForSelector('[data-testid="fn-statements"] [data-testid="sql-block"]');
const sqlText = await page.textContent('[data-testid="fn-statements"] [data-testid="sql-text"]');
assert.match(sqlText, /\nFROM `orders`\nINNER JOIN `customers`\n  ON .*\nWHERE .*\n  AND `orders`\.`TOTAL` > \?\nORDER BY .*\nLIMIT \?$/s);
await page.screenshot({ path: "../e2e-artifacts/function-sql.png", fullPage: true });
await page.click('[data-testid="sql-copy"]').catch(() => {});
step("frames: class + method + file:line in the function list, cut SQL frame shows the full formatted statement");

// Request timeline: flame chart (x = time, rows = depth) plus the calls in execution order
const TL = `e2e-tl${SUFFIX}`;
await page.waitForFunction((a) => [...document.querySelectorAll('[data-testid="app-select"] option')].some((o) => o.value === a), TL);
await page.selectOption('[data-testid="app-select"]', TL);
await page.click('nav a[href="/requests"]');
await page.waitForFunction(() => document.querySelectorAll('[data-testid="req-table"] tbody tr a').length === 1);
await page.locator('[data-testid="req-table"] tbody tr a').first().click();
await page.waitForSelector('[data-testid="req-timeline"] [data-testid="tl-call"]');
assert.equal(await page.locator('[data-testid="tl-call"]').count(), 19);
const rowsText = await page.locator('[data-testid="tl-row"]').allTextContents();
assert.equal(rowsText.length, 19);
assert.match(rowsText[0], /^.?\{main\}/);
assert.match(rowsText[1], /boot/);
assert.match(rowsText[2], /PDO::__construct/);
assert.ok(rowsText.findIndex((t) => /findWithCustomer/.test(t)) > rowsText.findIndex((t) => /OrderController::show/.test(t)), "list keeps execution order");
await page.hover('[data-testid="tl-call"] >> nth=3');
assert.match(await page.textContent('[data-testid="tl-info"]'), /\S/);
await page.screenshot({ path: "../e2e-artifacts/request-timeline.png", fullPage: true });
// click a call: zoom to it, then reset
await page.locator('[data-testid="tl-row"]', { hasText: "OrderRepository::findWithCustomer" }).first().click();
await page.waitForFunction(() => !document.querySelector('[data-testid="tl-reset"]').disabled);
assert.ok((await page.locator('[data-testid="tl-call"]').count()) < 19, "zoom hides calls outside the window");
await page.click('[data-testid="tl-reset"]');
assert.equal(await page.locator('[data-testid="tl-call"]').count(), 19);
// collapse the first subtree: its children leave the list
await page.locator('[data-testid="tl-row"] button.tg').first().click();
assert.ok((await page.locator('[data-testid="tl-row"]').count()) < 19, "collapsing hides descendants");
// a request that carries no timeline explains how to enable it
await page.click('nav a[href="/requests"]');
await page.selectOption('[data-testid="app-select"]', SYM);
await page.waitForFunction(() => document.querySelectorAll('[data-testid="req-table"] tbody tr a').length >= 1);
await page.locator('[data-testid="req-table"] tbody tr a').first().click();
await page.waitForSelector('[data-testid="timeline-empty"]');
assert.match(await page.textContent('[data-testid="timeline-empty"]'), /php_profiler\.timeline/);
step("timeline: flame chart with 19 calls, list in execution order, zoom + reset, collapse, empty state names the INI switch");

// Time categories and class graph, on the app that spans every category
const CAT = `e2e-cat${SUFFIX}`;
await page.waitForFunction((a) => [...document.querySelectorAll('[data-testid="app-select"] option')].some((o) => o.value === a), CAT);
await page.click('nav a[href="/"]');
await page.selectOption('[data-testid="app-select"]', CAT);
await page.waitForFunction(() => document.querySelector('[data-testid="cat-bar"] li[data-cat="db"] .mono')?.textContent?.includes("600.0 µs"));
const legend = await page.locator('[data-testid="cat-bar"] li').first().evaluate((el) => el.parentElement.textContent.replace(/\s+/g, " "));
assert.match(legend, /Database & cache 600\.0 µs · 36\.4%.*External HTTP & sockets 300\.0 µs · 18\.2%.*File I\/O 150\.0 µs.*Include & compile 100\.0 µs.*Sleep 50\.0 µs.*PHP code 450\.0 µs · 27\.3%/);
assert.equal(await page.locator('[data-testid="cat-donut"] circle[data-cat]').count(), 6);
assert.match(await page.getAttribute('[data-testid="cat-donut"]', "aria-label"), /Database & cache 36\.4%.*PHP code 27\.3%/);
assert.match(await page.textContent('[data-testid="cat-tops"]'), /PDOStatement::execute.*600\.0 µs/s);
await page.waitForSelector('[data-testid="route-breakdown"] tbody tr');
assert.match(await page.textContent('[data-testid="route-breakdown"]'), /GET\s*\/cat\/\{id\}.*1\.65 ms/s);
await page.screenshot({ path: "../e2e-artifacts/dashboard-breakdown.png" });
step("dashboard: time split db 36.4% / http 18.2% / io / compile / sleep / php 27.3%, top DB function and per-route bar");

await page.click('nav a[href="/classes"]');
await page.waitForSelector('[data-testid="cg-node"]');
const centerText = () => page.textContent('[data-testid="cg-center"]');
assert.match(await centerText(), /^\{main\}/, "opens on the entry point");
const side = (which) => page.locator(`[data-testid="cg-node"][data-side="${which}"]`).evaluateAll((els) => els.map((e) => [e.textContent.trim().slice(0, 12), e.dataset.cat]));
assert.deepEqual((await side("callee")).map(([t]) => t.slice(0, 3)), ["Ctl"]);
await page.locator('[data-testid="cg-node"][data-side="callee"]').first().click();
assert.match(await centerText(), /^Ctl/);
assert.deepEqual((await side("caller")).map(([t]) => t.slice(0, 6)), ["{main}"]);
const callees = await side("callee");
assert.ok(callees.length >= 2 && callees.some(([t]) => t.startsWith("Repo")), JSON.stringify(callees));
await page.screenshot({ path: "../e2e-artifacts/classes.png" });
await page.locator('[data-testid="cg-node"][data-side="callee"]', { hasText: "Repo" }).first().click();
assert.ok((await side("callee")).some(([t, c]) => t.startsWith("PDOStatement") && c === "db"));
assert.ok((await page.locator('[data-testid="cg-edge"]').count()) >= 2);
await page.click('[data-testid="cg-back"]');
assert.match(await centerText(), /^Ctl/);
await page.fill('[data-testid="cg-search"]', "PDOStatement");
await page.press('[data-testid="cg-search"]', "Enter");
assert.match(await centerText(), /^PDOStatement/);
assert.ok((await side("caller")).some(([t]) => t.startsWith("Repo")));
step("classes: focus view opens on {main}, click walks Ctl -> Repo -> PDOStatement (database colour), back and search work");

await page.click('nav a[href="/routes"]');
await page.locator('[data-testid="routes-table"] tbody tr a').first().click();
await page.waitForSelector('[data-testid="route-breakdown-panel"] [data-testid="cat-bar"]');
await page.waitForSelector('[data-testid="class-graph"] [data-testid="cg-node"]');
await page.screenshot({ path: "../e2e-artifacts/route-breakdown.png" });
await page.click('nav a[href="/requests"]');
await page.locator('[data-testid="req-table"] tbody tr a').first().click();
await page.waitForSelector('[data-testid="req-breakdown"] [data-testid="cat-bar"] li[data-cat="http"]');
await page.waitForSelector('[data-testid="class-graph"] [data-testid="cg-node"]');
await page.screenshot({ path: "../e2e-artifacts/request-breakdown.png" });
step("route and request detail show the time split and the class graph");
await page.selectOption('[data-testid="app-select"]', APP);

await page.click('nav a[href="/functions"]');
await page.fill('[data-testid="fn-filter"]', "a");
await page.waitForFunction(() => document.querySelectorAll('[data-testid="fn-table"] tbody tr').length >= 1);
await page.locator('[data-testid="fn-table"] tbody tr a', { hasText: /^binternal/ }).first().click().catch(async () => {
  await page.fill('[data-testid="fn-filter"]', "");
  await page.locator('[data-testid="fn-table"] tbody tr a', { hasText: /^binternal/ }).first().click();
});
await page.waitForSelector('[data-testid="fn-summary"]');
assert.match(await page.textContent('[data-testid="fn-summary"]'), /Self 180\.0 µs · Inclusive 180\.0 µs/);
await page.screenshot({ path: "../e2e-artifacts/function.png" });
step("functions -> function detail: self/inclusive 180.0 µs");

await page.click('nav a[href="/live"]');
execFileSync("python3", ["../tools/send-sample.py", "--fixture", "--suffix", SUFFIX], { stdio: "ignore" });
await page.waitForFunction(() => document.querySelectorAll('[data-testid="live-list"] tbody tr a').length >= 3, null, { timeout: 15000 });
await page.screenshot({ path: "../e2e-artifacts/live.png" });
step("live view: new requests appear without reloading");

// Filter: only server errors. The filter is applied by the server, so nothing else is even sent.
await page.getByRole("button", { name: "clear", exact: true }).click();
await page.selectOption('[data-testid="live-status"]', "5xx");
await page.waitForSelector('[data-testid="live-clear-filters"]');
await page.waitForTimeout(900); // debounce + round trip
execFileSync("python3", ["../tools/send-sample.py", "--fixture", "--suffix", SUFFIX], { stdio: "ignore" });
await page.waitForFunction(() => document.querySelectorAll('[data-testid="live-list"] tbody tr a').length === 1, null, { timeout: 15000 });
await page.waitForTimeout(1500);
assert.equal(await page.locator('[data-testid="live-list"] tbody tr a').count(), 1);
assert.match(await page.textContent('[data-testid="live-list"] tbody tr'), /\/orders\/\{id\}\s*\/orders\/12.*500/s);
await page.screenshot({ path: "../e2e-artifacts/live-filtered.png" });
await page.click('[data-testid="live-clear-filters"]');
assert.equal(await page.inputValue('[data-testid="live-status"]'), "");
step("live filters: with status 5xx only the 500 of three new requests is shown; filters clear again");

await page.click('nav a[href="/flame"]');
await page.waitForSelector('[data-testid="flame"] svg g');
step("aggregate flame graph renders");

assert.deepEqual(errors, [], "browser console/page errors");
step("no console or page errors");
await browser.close();
console.log("UI e2e: PASS");
