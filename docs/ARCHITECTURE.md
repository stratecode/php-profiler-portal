# Architecture

```mermaid
flowchart LR
  subgraph PHP["PHP process (php-profiler extension)"]
    X[call tree → folded stacks]
  end
  X -- "UDP :9000 (≤1400 B datagrams)<br/>or TCP :9001 (NDJSON)" --> V

  subgraph Docker["docker compose"]
    V[Vector<br/>normalize · route · explode]
    CH[(ClickHouse<br/>stack_samples · requests · sql_queries · io_ops)]
    M[migrate<br/>one-shot SQL]
    API[API · Node/Fastify<br/>REST + WebSocket]
    UI[UI · Vue 3 via nginx]
  end

  M -- "idempotent migrations" --> CH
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
| `vector` | `timberio/vector` | UDP + TCP sources → `normalize` (validate `v`, build `rid`, timestamps) → `route` by type → `explode_stacks` (one row per sample) / `shape_requests` (flattens `http`, builds the route key) → sinks | `127.0.0.1:9000/udp`, `127.0.0.1:9001/tcp` |
| `migrate` | `clickhouse-server` | One-shot: applies `clickhouse/migrations/*.sql` (idempotent) before `api` and `vector` start, so an existing volume gets new columns on update | – |
| `clickhouse` | `clickhouse/clickhouse-server` | Storage and all aggregation (percentiles, per-function self/inclusive time) | `127.0.0.1:8123` |
| `api` | built from `api/` | Read-only REST over ClickHouse; WebSocket fan-out of new requests; `/internal/events` (token-protected, used by Vector only) | `127.0.0.1:3000` |
| `ui` | built from `ui/` | Static Vue app; nginx proxies `/api/` (incl. WebSocket upgrade) to `api` | `127.0.0.1:8080` |

Everything is bound to `127.0.0.1`: this is a local, single-user tool with no authentication.

## Data model

```
stack_samples(ts, app, host, pid, req, rid, dgram, stack, self_ns, leaf*, depth*)   * materialized
requests     (ts, app, host, pid, req, rid, wall_ns, datagrams,
              http_method, http_path, http_route, http_route_key, http_status, http_bytes,
              http_host, http_query, http_query_keys, http_headers,
              mem_peak_bytes, mem_peak_real_bytes, mem_usage_bytes, mem_limit_bytes, mem_rss_bytes,
              error_type, error_message, error_file, error_line, error_oom)
```

Both are `MergeTree`, partitioned by day, ordered by `(app, ts)`, with a 30-day TTL
(`clickhouse/migrations/001-schema.sql`). `self_ns` is exact: the extension measures every call, it does not sample.
Inclusive time per function is derived at query time: a function is counted once per stack that contains it,
so recursion is not double counted.

## API

All endpoints accept `range` (`5m 15m 1h 6h 24h 7d 30d`) or `from`/`to` (epoch ms), and `app`.

| Endpoint | Returns |
|---|---|
| `GET /api/health` | ClickHouse reachability, connected live clients |
| `GET /api/apps` | Apps seen, request counts, p95 |
| `GET /api/overview` | KPIs (count, p50/p95/p99, max, datagram loss) and a gap-filled time series |
| `GET /api/requests` | Paged request list (`sort=ts\|wall_ns\|mem`, `error=fatal\|oom`, `min_ms`, `method`, `status=2xx\|404…`, `route`, `limit`, `offset`) |
| `GET /api/requests/detail?rid=` | One request: summary, flame tree, per-function self/inclusive time |
| `GET /api/sql`, `/api/sql/detail?sql=&kind=` | Statements ranked by total/avg/max time, calls, N+1 requests (`kind`, `repeated=1`, `q`); one statement with callers and slowest requests |
| `GET /api/io` | Targets (`kind=http\|file`) and per-function totals; targets come from the extension's top-100 paths, so they are a lower bound |
| `GET /api/routes` | HTTP calls grouped by method + route key: requests, p50/p95/p99, 5xx/4xx, error rate, avg size (`sort=requests\|p95_ns\|errors\|error_rate\|total_ns`, `method`, `q`) |
| `GET /api/breakdown` | Self time split into database & cache, external HTTP, file I/O, include & compile, sleep and PHP code, plus the heaviest functions of each category. Scope: whole window, `route`+`method`, or one `rid` |
| `GET /api/breakdown/routes` | The same split for the heaviest HTTP calls (`limit`, `method`) |
| `GET /api/classes` | Class-to-class call graph with the time below every edge (same scope as `/api/breakdown`; 30 heaviest classes) |
| `GET /api/routes/detail?method=&route=` | One call over time: series (requests, p50/p95, 5xx), status split, concrete paths, query parameters seen, slowest requests, latest 5xx |
| `GET /api/functions` | Top functions (`sort=self_ns\|incl_ns\|requests`, `q` filter) |
| `GET /api/functions/detail?name=` | Callers, callees, requests where the function costs most |
| `GET /api/flame` | Aggregate flame tree for the range |
| `WS /api/ws?app=&url=&method=&status=&fn=` | `{"type":"hello","filter":{…}}` then `{"type":"request","data":{…}}` for every ingested request that matches the filter. `url`: substring of path or route key; `method`: HTTP method; `status`: `5xx` or `404`; `fn`: substring of any frame of the call paths, i.e. a class or a method. Send `{"type":"filter","filter":{…}}` to change it without reconnecting (answered with `{"type":"filter"}`). The `fn` filter looks the call paths up in ClickHouse (they are stored ~1 s after the summary arrives), at most 64 lookups in flight |

User input reaches ClickHouse only as bound query parameters.
