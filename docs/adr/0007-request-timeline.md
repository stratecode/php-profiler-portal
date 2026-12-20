# 0007. Per-request timeline

## Context
Aggregated stacks (flame graph, class focus view) merge every call of a function, so the order in which PHP executed things is lost. PHP runs sequentially: function 1 calls 2, then 3, and the useful picture is a tree laid over a time line.

## Decision
The extension optionally sends an ordered call log (`timeline` message, see PROTOCOL.md). The portal stores one row per call in `timeline_calls` (ORDER BY rid, start_ns, depth; 30 day TTL) and shows on request detail (a) a flame chart: X = time, rows = depth, colour = time category, drag to zoom, click a call to zoom to it; (b) the same calls as an indented list in execution order with start, duration, self time and collapsible subtrees. Off by default: it is opt-in on the extension and the panel explains the INI switch when no data exists.

## Consequences
Cost is bounded on the extension (min duration 200 us, 2000 calls, longest kept) and on the portal (100k rows per request, 800 list rows). Short calls are missing by design; `request.timeline.truncated` tells when calls were dropped. Over UDP a large log needs many datagrams (about 30 calls each), so TCP or file is recommended with the feature on. The aggregated views are unchanged.
