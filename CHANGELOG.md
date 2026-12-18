# Changelog

## Unreleased

- Initial Docker stack: Vector (UDP ingest) → ClickHouse ← Fastify API (REST + WebSocket) ← Vue 3 UI.
- Dashboard, request list/detail, function list/detail, aggregate and per-request flame graphs, live view.
- HTTP context from the extension's `request` message (method, path, route template, status, size, host, query keys, headers); route key normalisation; TCP/NDJSON source; HTTP calls and route detail views; status/method/route filters; 5xx KPI.
- "Where the time goes": time split by category (database & cache, external HTTP, file I/O, include & compile, sleep, PHP code) on the dashboard, route and request detail, per-route bars, and a class call graph (Classes view). See ADR 0003.
- Donut chart of the time split next to the category legend.
- ClickHouse migrations applied by a `migrate` service (existing volumes keep their data).
- Datagram loss accounting, synthetic traffic generator, Vector unit tests, API unit tests, end-to-end test.
