# Changelog

## Unreleased

- Initial Docker stack: Vector (UDP ingest) → ClickHouse ← Fastify API (REST + WebSocket) ← Vue 3 UI.
- Dashboard, request list/detail, function list/detail, aggregate and per-request flame graphs, live view.
- HTTP context from the extension's `request` message (method, path, route template, status, size, host, query keys, headers); route key normalisation; TCP/NDJSON source; HTTP calls and route detail views; status/method/route filters; 5xx KPI.
- ClickHouse migrations applied by a `migrate` service (existing volumes keep their data).
- Datagram loss accounting, synthetic traffic generator, Vector unit tests, API unit tests, end-to-end test.
