# php-profiler portal

A local viewer for traces from the [php-profiler](https://github.com/stratecode/php-profiler) extension.
One `docker compose up` gives you ingest, storage, an API (REST + WebSocket) and a Vue dashboard.

```
PHP process ──UDP :9000──▶ Vector ──▶ ClickHouse ◀── API (Fastify) ◀── UI (Vue, :8080)
(php-profiler)               └────────── live requests ───────▶ API ──WebSocket──▶ browser
```

| | |
|---|---|
| **Ingest** | [Vector](https://vector.dev) listens on UDP `9000`, validates the datagrams and writes rows in batches. |
| **Storage** | [ClickHouse](https://clickhouse.com): columnar, ~230 MB RAM idle, 30-day TTL. |
| **API** | Node 22 + Fastify: REST queries and `WS /api/ws` live feed. |
| **UI** | Vue 3: dashboard, requests, flame graphs, hottest functions, callers/callees, live view. |

Why these choices: [ADR 0001](docs/adr/0001-storage-and-backend.md) · design: [ARCHITECTURE](docs/ARCHITECTURE.md) ·
wire format: [PROTOCOL](docs/PROTOCOL.md) · next steps: [ROADMAP](docs/ROADMAP.md).

## Quick start

Requirements: Docker with Compose v2.

```bash
docker compose up -d --build --wait     # or: make up
python3 tools/send-sample.py            # 200 synthetic requests (stdlib only)
open http://127.0.0.1:8080
```

Stop with `docker compose down` (data is kept in the `clickhouse-data` volume; add `-v` to wipe it).

## Send real traces from php-profiler

The UDP export is currently a proof of concept in the extension (not merged yet); the datagram format it
produces is what this portal ingests ([PROTOCOL](docs/PROTOCOL.md)). Point it at Vector:

```bash
# PHP on the host
PHP_PROFILER_UDP=127.0.0.1:9000 php app.php

# PHP in a container
docker run --rm --add-host=host.docker.internal:host-gateway \
  -e PHP_PROFILER_UDP=host.docker.internal:9000 …
# …or join the compose network and use the service name:
docker run --rm --network php-profiler-portal_default -e PHP_PROFILER_UDP=vector:9000 …
```

UDP is fire-and-forget: if the portal is down the extension does not block. If datagrams are dropped
(e.g. a flood of requests), the dashboard shows the *datagram loss* instead of hiding it.

## Configuration

Defaults work out of the box. To change them copy `.env.example` to `.env`:
`CLICKHOUSE_PASSWORD`, `INGEST_TOKEN` (shared by Vector and the API), `UI_PORT`, `API_PORT`, `UDP_PORT`.
All ports bind to `127.0.0.1` and there is **no authentication**: do not expose them on a shared network.
Retention (30 days) is set in `clickhouse/init/001-schema.sql` and only applies to a fresh volume.

## Development and tests

```bash
make test         # API unit tests (vitest) + type checks (API and UI)
make vector-test  # unit tests of the Vector pipeline
make up && make e2e   # datagram → Vector → ClickHouse → API/WebSocket → real browser (Playwright)
```

`make e2e` asserts exact numbers (the fixture has known self times), WebSocket delivery directly and through
the nginx proxy, datagram-loss accounting, input validation and the main UI flows.

Hot-reload development: `cd api && npm run dev` and `cd ui && npm run dev` (Vite proxies `/api` to `:3000`)
against the compose services `clickhouse` and `vector`.

## Layout

```
vector/       ingest pipeline + its tests
clickhouse/   schema (runs on first start)
api/          Fastify API (TypeScript)
ui/           Vue 3 app + nginx
tools/        synthetic traffic generator
e2e/          end-to-end tests
docs/         ADRs, architecture, protocol, roadmap
```

## License

[MIT](LICENSE) © Stratecode
