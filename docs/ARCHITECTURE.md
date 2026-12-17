# Architecture

```mermaid
flowchart LR
  subgraph PHP["PHP process (php-profiler extension)"]
    X[call tree → folded stacks]
  end
  X -- "UDP :9000<br/>JSON datagrams ≤1400 B" --> V

  subgraph Docker["docker compose"]
    V[Vector<br/>normalize · route · explode]
    CH[(ClickHouse<br/>stack_samples · requests)]
    API[API · Node/Fastify<br/>REST + WebSocket]
    UI[UI · Vue 3 via nginx]
  end

  V -- "rows (batched, 1 s)" --> CH
  V -- "request events (NDJSON)" --> API
  API -- SQL --> CH
  UI -- "/api/* REST" --> API
  API -. "/api/ws live requests" .-> UI
  B([browser :8080]) --> UI
```

## Services

| Service | Image | Role | Port (host) |
|---|---|---|---|
| `vector` | `timberio/vector` | UDP source → `normalize` (validate `v`, build `rid`, timestamps) → `route` by type → `explode_stacks` (one row per sample) / `shape_requests` → sinks | `127.0.0.1:9000/udp` |
| `clickhouse` | `clickhouse/clickhouse-server` | Storage and all aggregation (percentiles, per-function self/inclusive time) | `127.0.0.1:8123` |
| `api` | built from `api/` | Read-only REST over ClickHouse; WebSocket fan-out of new requests; `/internal/events` (token-protected, used by Vector only) | `127.0.0.1:3000` |
| `ui` | built from `ui/` | Static Vue app; nginx proxies `/api/` (incl. WebSocket upgrade) to `api` | `127.0.0.1:8080` |

Everything is bound to `127.0.0.1`: this is a local, single-user tool with no authentication.

## Data model

```
stack_samples(ts, app, host, pid, req, rid, dgram, stack, self_ns, leaf*, depth*)   * materialized
requests     (ts, app, host, pid, req, rid, wall_ns, datagrams)
```

Both are `MergeTree`, partitioned by day, ordered by `(app, ts)`, with a 30-day TTL
(`clickhouse/init/001-schema.sql`). `self_ns` is exact: the extension measures every call, it does not sample.
Inclusive time per function is derived at query time: a function is counted once per stack that contains it,
so recursion is not double counted.

## API

All endpoints accept `range` (`5m 15m 1h 6h 24h 7d 30d`) or `from`/`to` (epoch ms), and `app`.

| Endpoint | Returns |
|---|---|
| `GET /api/health` | ClickHouse reachability, connected live clients |
| `GET /api/apps` | Apps seen, request counts, p95 |
| `GET /api/overview` | KPIs (count, p50/p95/p99, max, datagram loss) and a gap-filled time series |
| `GET /api/requests` | Paged request list (`sort=ts\|wall_ns`, `min_ms`, `limit`, `offset`) |
| `GET /api/requests/detail?rid=` | One request: summary, flame tree, per-function self/inclusive time |
| `GET /api/functions` | Top functions (`sort=self_ns\|incl_ns\|requests`, `q` filter) |
| `GET /api/functions/detail?name=` | Callers, callees, requests where the function costs most |
| `GET /api/flame` | Aggregate flame tree for the range |
| `WS /api/ws?app=` | `{"type":"hello"}` then `{"type":"request","data":{…}}` for every ingested request |

User input reaches ClickHouse only as bound query parameters.
