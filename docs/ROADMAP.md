# Roadmap

- [x] Docker stack: Vector → ClickHouse ← API (REST + WebSocket) ← Vue UI
- [x] `stacks` + `request` messages (flame graph, hot functions, latency, loss accounting)
- [x] End-to-end test (datagram → Vector → ClickHouse → API/WebSocket → browser)
- [ ] Memory / GC / peak-RSS message type and dashboard panels (needs extension support)
- [ ] SQL message type: slow queries, N+1 detection, normalised statements (needs extension support)
- [ ] I/O message type (file reads/writes per request)
- [ ] Import cachegrind / speedscope files produced by the extension (drag & drop)
- [ ] Compare two requests / two time ranges (diff flame graph)
- [ ] Optional auth and non-loopback binding for shared dev servers
- [ ] Retention setting without editing SQL
