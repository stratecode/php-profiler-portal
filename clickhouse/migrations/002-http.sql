-- HTTP context of a request (php-profiler `request.http`, see docs/PROTOCOL.md).
-- Idempotent: safe to run on every start (see the `migrate` service).
ALTER TABLE portal.requests
    ADD COLUMN IF NOT EXISTS http_method     LowCardinality(String),
    ADD COLUMN IF NOT EXISTS http_path       String,                -- without query string
    ADD COLUMN IF NOT EXISTS http_route      String,                -- template from the app, e.g. /orders/{id}; '' if unknown
    ADD COLUMN IF NOT EXISTS http_route_key  String,                -- grouping key: http_route, else the normalised path
    ADD COLUMN IF NOT EXISTS http_status     UInt16,
    ADD COLUMN IF NOT EXISTS http_bytes      UInt64,                -- Content-Length when > 0
    ADD COLUMN IF NOT EXISTS http_host       LowCardinality(String),
    ADD COLUMN IF NOT EXISTS http_query      String,                -- only when the extension sends the full query
    ADD COLUMN IF NOT EXISTS http_query_keys Array(String),
    ADD COLUMN IF NOT EXISTS http_headers    Map(String, String);   -- only the opt-in allowlist, as sent
