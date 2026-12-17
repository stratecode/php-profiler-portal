# Changelog

## Unreleased

- Initial Docker stack: Vector (UDP ingest) → ClickHouse ← Fastify API (REST + WebSocket) ← Vue 3 UI.
- Dashboard, request list/detail, function list/detail, aggregate and per-request flame graphs, live view.
- Datagram loss accounting, synthetic traffic generator, Vector unit tests, API unit tests, end-to-end test.
