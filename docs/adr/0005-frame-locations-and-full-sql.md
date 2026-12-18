# 0005. Frame locations and full SQL

## Context
Frames came as bare names: `compile: /path`, `Class::method`, `SQL: <statement cut at 160 bytes>`. Reading a profile needs class, method, file and line together, and a SQL frame is useless when the query is cut.

## Decision
- The extension sends a `symbols` message (declaration file and line per frame text). The portal stores it in `symbols` (ReplacingMergeTree by app, name, file) and serves the latest per name at `GET /api/symbols`; the UI loads it once per app filter and renders every frame through one `Frame` component.
- Declaration line, not call-site line: a frame is a function, many call sites aggregate into it. Call-site lines stay where they already are (SQL callers).
- A cut `SQL:` frame is resolved by prefix against `sql_queries` (the extension keeps up to 1024 bytes there), returned as `statements` by `/api/functions/detail`. Several statements can share one prefix; all are listed.
- SQL is laid out for reading in the browser only; the copy button copies the stored text unchanged.

## Consequences
Old extensions still work (frames show without location). Two functions with the same text in different files (conditional declarations) show the most recent one. The extension's UDP traffic grows by the one-time symbols per worker.
