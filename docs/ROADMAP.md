# Roadmap

- [x] Docker stack: Vector → ClickHouse ← API (REST + WebSocket) ← Vue UI
- [x] `stacks` + `request` messages (flame graph, hot functions, latency, loss accounting)
- [x] TCP/NDJSON ingest and HTTP context (method, route, status, size, query keys, headers); HTTP calls view with 5xx/4xx rates and per-call history
- [x] Where the time goes: category split (database, external HTTP, file I/O, compile, sleep, PHP), per-route split and a class call graph, derived from the call paths already sent
- [x] End-to-end test (datagram → Vector → ClickHouse → API/WebSocket → browser)
- [x] Peak memory, `memory_limit` and fatal/out-of-memory per request (KPIs, per-route p95, request detail)
- [ ] GC and per-function memory (needs extension support)
- [x] SQL message type: heaviest statements, N+1 suspects, callers, per-request panel (PDO only)
- [x] I/O message type: external HTTP targets and files, per-function totals, bytes read/written
- [ ] Import cachegrind / speedscope files produced by the extension (drag & drop)
- [ ] Compare two requests / two time ranges (diff flame graph)
- [x] Frames as class + method + file + line (`symbols` message) and full, copyable SQL for cut SQL frames
- [x] Per-request timeline: flame chart (x = time, rows = depth) and calls in execution order (opt-in `timeline` message)
- [x] Live view filtered by URL, HTTP method, status and class/method (server-side)
- [ ] Optional auth and non-loopback binding for shared dev servers
- [ ] Alerting-style views on HTTP patterns (error bursts, new routes, latency regressions between two periods)
- [ ] Vector `file` source in compose for lossless ingestion
- [ ] Retention setting without editing SQL
