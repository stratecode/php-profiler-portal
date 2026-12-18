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
await page.locator('[data-testid="req-table"] tbody tr a').first().click();
await page.waitForSelector('[data-testid="http-meta"]');
assert.match(await page.textContent('[data-testid="http-meta"]'), /500.*GET.*\/orders\/12/s);
await page.screenshot({ path: "../e2e-artifacts/request-http.png" });
step("requests filtered by 5xx -> request detail shows the HTTP block");

await page.click('nav a[href="/functions"]');
await page.fill('[data-testid="fn-filter"]', "a");
await page.waitForFunction(() => document.querySelectorAll('[data-testid="fn-table"] tbody tr').length >= 1);
await page.locator('[data-testid="fn-table"] tbody tr a', { hasText: /^b$/ }).first().click().catch(async () => {
  await page.fill('[data-testid="fn-filter"]', "");
  await page.locator('[data-testid="fn-table"] tbody tr a', { hasText: /^b$/ }).first().click();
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

await page.click('nav a[href="/flame"]');
await page.waitForSelector('[data-testid="flame"] svg g');
step("aggregate flame graph renders");

assert.deepEqual(errors, [], "browser console/page errors");
step("no console or page errors");
await browser.close();
console.log("UI e2e: PASS");
