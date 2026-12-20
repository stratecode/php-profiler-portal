# Changelog

## Unreleased

- Initial Docker stack: Vector (UDP ingest) → ClickHouse ← Fastify API (REST + WebSocket) ← Vue 3 UI.
- Dashboard, request list/detail, function list/detail, aggregate and per-request flame graphs, live view.
- HTTP context from the extension's `request` message (method, path, route template, status, size, host, query keys, headers); route key normalisation; TCP/NDJSON source; HTTP calls and route detail views; status/method/route filters; 5xx KPI.
- "Where the time goes": time split by category (database & cache, external HTTP, file I/O, include & compile, sleep, PHP code) on the dashboard, route and request detail, per-route bars, and a class call graph (Classes view). See ADR 0003.
- Donut chart of the time split next to the category legend.
- Memory per request: peak/limit/RSS from `request.mem`, fatal errors from `request.error`, out-of-memory detection; dashboard KPIs and chart, most memory-hungry requests, per-route memory p95 and OOM count, request detail with memory bar and fatal message, `error=fatal|oom` filter.
- Live view filters by URL/route, HTTP method, status and class or method, applied by the server over the WebSocket (changeable without reconnecting).
- SQL and I/O from the extension's `sql`/`io` messages (migration 004): Queries view with N+1 filter and statement detail (callers, slowest requests), I/O view (external HTTP, files, per-function totals), SQL/I/O panels and columns on request detail and lists, dashboard KPIs (SQL queries, N+1 suspects, file/HTTP I/O) and panels, average SQL per request on routes; `SQL: …` frames count as database time. PROTOCOL corrected: PHP-FPM reports OOM on 7.4 too, only the CLI before 8.2 sends nothing.
- Frames show class, method, file and line: `symbols` message from the extension (migration 005, `GET /api/symbols`), a `Frame` component used in function lists, details, flame hover and time breakdown; `include` and `SQL` frames get their own labels. Requires php-profiler with the `symbols` message; without it frames render without a location. See ADR 0005.
- A cut `SQL: …` frame resolves to the full statements (`/api/functions/detail` -> `statements`); the SQL is laid out over several lines with a copy button, also on the query detail.
- Classes view redesigned as a focus view: one class in the middle, callers on the left and callees on the right (12 each, rest summed), click to move, back button, search and top-class chips; `/api/classes?max_nodes=` returns the whole graph for it. Replaces the whole-program graph, unreadable beyond a few dozen classes. See ADR 0006.
- ClickHouse migrations applied by a `migrate` service (existing volumes keep their data).
- Datagram loss accounting, synthetic traffic generator, Vector unit tests, API unit tests, end-to-end test.
- Request timeline (migration 006, `timeline` message, `GET /api/requests/timeline`): on request detail, a flame chart where X is time and rows are call depth, plus the calls in execution order with self time, collapsible subtrees and zoom. Needs php-profiler with `php_profiler.timeline=on`; requests without it show how to enable it. See ADR 0007.
