-- `timeline` messages (docs/PROTOCOL.md): the calls of a request in execution order, for the flame chart.
-- One row per call. start_ns is relative to the first call of the request.
CREATE TABLE IF NOT EXISTS portal.timeline_calls
(
    ts       DateTime64(3, 'UTC'),
    app      LowCardinality(String),
    host     LowCardinality(String),
    pid      UInt32,
    req      UInt64,
    rid      String,
    start_ns UInt64,
    dur_ns   UInt64,
    depth    UInt32,
    fn       String,   -- frame text as in stacks
    `line`   UInt32    -- line in the caller that made the call (0 = unknown)
)
ENGINE = MergeTree
PARTITION BY toYYYYMMDD(ts)
ORDER BY (rid, start_ns, depth)
TTL toDateTime(ts) + INTERVAL 30 DAY;

ALTER TABLE portal.requests
    ADD COLUMN IF NOT EXISTS timeline_calls     UInt32,   -- request.timeline totals; 0 = not recorded
    ADD COLUMN IF NOT EXISTS timeline_messages  UInt32,   -- how many `timeline` messages were sent (loss detection)
    ADD COLUMN IF NOT EXISTS timeline_truncated UInt8;    -- 1 = the extension left out calls (cap)
