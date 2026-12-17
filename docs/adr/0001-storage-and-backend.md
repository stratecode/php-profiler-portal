# ADR 0001: ClickHouse for storage, Vector for ingest, Node/Fastify for the API

Status: accepted · Date: 2026-12-17

## Context

The portal must run locally under Docker and show traces from php-profiler: a dashboard, metrics and
per-request detail, with a REST API and WebSockets. The extension emits many small additive UDP datagrams
of exact folded stacks (`docs/PROTOCOL.md`); a busy request is a few dozen datagrams, a busy dev machine a
few thousand datagrams per second. The queries that matter are aggregations over millions of
`(stack, self_ns)` rows: percentiles, per-function self/inclusive time, flame trees. The database should
be light for a laptop but must not be a dead end if the portal is ever shared by a team.

## Options considered

| | ClickHouse | DuckDB (embedded) | TimescaleDB (PostgreSQL) |
|---|---|---|---|
| Ingest from Vector | native `clickhouse` sink (batching, retries, backpressure) | no Vector sink: needs a writer service that owns the DB file | native `postgres` sink |
| Concurrent writer + readers | yes (server) | one process owns the file; API and writer would have to be the same process | yes (server) |
| Columnar scans + compression | yes | yes | row store (compression via extension) |
| Array functions for stack splitting (`splitByChar`, `ARRAY JOIN`, `arrayDistinct`) | native | native (`string_split`, `unnest`) | `string_to_array` + `unnest`, row-oriented |
| Footprint | one 677 MB image; measured ~230 MB RSS | none (library) | ~ Postgres + extension |
| Growth path (shared server) | the same engine | would need a rewrite | fine |

## Decision

* **ClickHouse** (`clickhouse-server:24.8-alpine`). It is the only option where ingestion needs no
  code of ours, readers and writers are independent processes, and the aggregation SQL is a one-liner
  per endpoint. DuckDB is lighter but Vector has no DuckDB sink (checked against Vector's sink list), so
  ingest and query would live in one process we would have to write and keep alive; its only advantage
  is not running a server. TimescaleDB ingests natively too, but its row store is a poorer fit for
  scanning and splitting millions of stack strings; that is reasoning, not a measurement.
* **Vector** receives UDP, validates, explodes datagrams into rows and writes to ClickHouse. It also posts each
  request summary to the API, which fans it out over WebSocket. Vector config is plain data, unit-tested
  with `vector test`, and absorbs protocol changes without touching the API.
* **API in Node 22 + Fastify + `@clickhouse/client`**, TypeScript. Same language as the UI, small
  (runtime image 260 MB, ~25 MB RSS), first-class WebSocket support, JSON-schema validation of query strings.
  Alternatives (Go, Rust) would be faster to start but add a second toolchain for a read-only query layer
  whose cost is dominated by ClickHouse.
* **UI in Vue 3 + Vite + vue-router**, with hand-written SVG charts and flame graph (no chart library;
  the bundle is ~38 kB gzipped for the entry chunk).

## Consequences

* Measured here (one laptop-class container host, synthetic data): idle RSS ClickHouse 229 MB, Vector 31 MB,
  API 25 MB, nginx 5 MB; 3,000 requests (≈5,300 datagrams) at 300 requests/s were all stored with 0 extra
  datagram loss; stored data compressed about 15× (975 KiB → 63 KiB for 5,877 call paths).
  These numbers come from synthetic traffic, not from a real application.
* DuckDB and TimescaleDB were **not benchmarked**; the comparison above is based on their documented
  architecture, not measurements.
* UDP is lossy by nature. Loss is made visible (expected vs received datagrams per request) instead of hidden.
* Retention is a 30-day TTL in the schema. Vector gives at-least-once delivery to ClickHouse, so a retry
  after a timeout could in theory store a batch twice; acceptable for a development tool.
* No authentication; all ports bind to `127.0.0.1`.
