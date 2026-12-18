-- `symbols` messages (docs/PROTOCOL.md): where each user function is declared, so the UI can show
-- class, method, file and line for a frame. The extension repeats symbols periodically, so rows are
-- replaced by (app, name, file) and the latest wins.
CREATE TABLE IF NOT EXISTS portal.symbols
(
    ts   DateTime64(3, 'UTC'),
    app  LowCardinality(String),
    name String,                 -- frame text as used in stacks: Class::method, function, {closure}
    file String,
    line UInt32                  -- line where the declaration starts
)
ENGINE = ReplacingMergeTree(ts)
ORDER BY (app, name, file)
TTL toDateTime(ts) + INTERVAL 90 DAY;
