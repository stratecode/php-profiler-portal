# 0004. SQL and I/O messages

## Context
The extension now streams `sql` and `io` messages and `request.sql`/`request.io` totals.

## Decision
- One ClickHouse row per statement (`sql_queries`) and per I/O entry (`io_ops`); request totals live on `requests`.
- N+1 is the extension's `repeated` flag, not re-derived by the portal.
- `io` function entries and path entries describe the same operations: they are stored with `entry` and never summed together. Per-target views use path entries only (a lower bound: top 100 per request); per-function views use function entries.
- HTTP targets are grouped by normalising numeric, UUID and hash path segments, like route keys (ADR 0002).
- `SQL: …` frames in stacks count as database time, so category totals include them.
- Callers are kept as JSON and aggregated in the API.

## Consequences
Queries are PDO-only, and curl_multi/redirects are invisible, as in the extension. Retention follows the existing 30-day TTL.
