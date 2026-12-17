-- php-profiler-portal storage schema (see docs/adr/0001-storage-and-backend.md).
-- Runs once, on first start of an empty data volume.

CREATE DATABASE IF NOT EXISTS portal;

-- One row per (request, distinct call path). self_ns is exact (no sampling).
CREATE TABLE IF NOT EXISTS portal.stack_samples
(
    ts       DateTime64(3, 'UTC'),
    app      LowCardinality(String),
    host     LowCardinality(String),
    pid      UInt32,
    req      UInt64,
    rid      String,                 -- host:pid:req:ts_ms, identifies one request
    dgram    UUID,                   -- one per received datagram (loss accounting)
    stack    String,                 -- folded stack "a;b;c", root first
    self_ns  UInt64,
    leaf     String MATERIALIZED arrayElement(splitByChar(';', stack), -1),
    depth    UInt16 MATERIALIZED length(splitByChar(';', stack)),
    INDEX idx_rid rid TYPE bloom_filter(0.01) GRANULARITY 4
)
ENGINE = MergeTree
PARTITION BY toYYYYMMDD(ts)
ORDER BY (app, ts)
TTL toDateTime(ts) + INTERVAL 30 DAY;

-- One row per request: wall time and how many stack datagrams the extension sent.
CREATE TABLE IF NOT EXISTS portal.requests
(
    ts        DateTime64(3, 'UTC'),
    app       LowCardinality(String),
    host      LowCardinality(String),
    pid       UInt32,
    req       UInt64,
    rid       String,
    wall_ns   UInt64,
    datagrams UInt32,
    INDEX idx_rid rid TYPE bloom_filter(0.01) GRANULARITY 4
)
ENGINE = MergeTree
PARTITION BY toYYYYMMDD(ts)
ORDER BY (app, ts)
TTL toDateTime(ts) + INTERVAL 30 DAY;
