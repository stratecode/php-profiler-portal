-- `sql` and `io` messages (docs/PROTOCOL.md): one row per distinct query / per I/O entry of a request,
-- plus the totals the `request` message carries.

-- One row per (request, query text, kind). The extension already replaced values with `?`.
CREATE TABLE IF NOT EXISTS portal.sql_queries
(
    ts       DateTime64(3, 'UTC'),
    app      LowCardinality(String),
    host     LowCardinality(String),
    pid      UInt32,
    req      UInt64,
    rid      String,
    kind     LowCardinality(String),   -- exec, prepare, execute, query
    sql      String,
    calls    UInt32,
    errors   UInt32,
    total_ns UInt64,
    max_ns   UInt64,
    `rows`   Int64,                    -- -1 = unknown (the driver does not say)
    repeated UInt8,                    -- 1 = same statement run repeatedly in this request (N+1 suspect)
    callers  String,                   -- JSON: [{"function","line","count"}]
    INDEX idx_rid rid TYPE bloom_filter(0.01) GRANULARITY 4
)
ENGINE = MergeTree
PARTITION BY toYYYYMMDD(ts)
ORDER BY (app, ts)
TTL toDateTime(ts) + INTERVAL 30 DAY;

-- One row per I/O entry. `entry` tells the two kinds apart: totals per PHP function ('function') and the
-- slowest paths or URLs ('path'). Never add the two kinds together: they describe the same operations.
CREATE TABLE IF NOT EXISTS portal.io_ops
(
    ts            DateTime64(3, 'UTC'),
    app           LowCardinality(String),
    host          LowCardinality(String),
    pid           UInt32,
    req           UInt64,
    rid           String,
    entry         LowCardinality(String),   -- function | path
    kind          LowCardinality(String),   -- function | file | http
    fn            LowCardinality(String),   -- PHP function ('' for path entries)
    path          String,                   -- file path or URL (credentials/query already stripped), '' for function entries
    target        String,                   -- grouping key: like path, but numeric/UUID/hash URL segments become {id}/{uuid}/{hash}
    calls         UInt32,
    errors        UInt32,
    time_ns       UInt64,
    bytes_read    UInt64,
    bytes_written UInt64,
    INDEX idx_rid rid TYPE bloom_filter(0.01) GRANULARITY 4
)
ENGINE = MergeTree
PARTITION BY toYYYYMMDD(ts)
ORDER BY (app, ts)
TTL toDateTime(ts) + INTERVAL 30 DAY;

ALTER TABLE portal.requests
    ADD COLUMN IF NOT EXISTS sql_calls        UInt32,   -- totals from request.sql / request.io; 0 = none
    ADD COLUMN IF NOT EXISTS sql_time_ns      UInt64,
    ADD COLUMN IF NOT EXISTS sql_messages     UInt32,   -- how many `sql` messages the extension sent (loss detection)
    ADD COLUMN IF NOT EXISTS io_calls         UInt32,
    ADD COLUMN IF NOT EXISTS io_errors        UInt32,
    ADD COLUMN IF NOT EXISTS io_time_ns       UInt64,
    ADD COLUMN IF NOT EXISTS io_bytes_read    UInt64,
    ADD COLUMN IF NOT EXISTS io_bytes_written UInt64,
    ADD COLUMN IF NOT EXISTS io_messages      UInt32;
