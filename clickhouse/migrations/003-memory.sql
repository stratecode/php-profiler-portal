-- Memory and fatal-error context of a request (request.mem / request.error, docs/PROTOCOL.md).
-- Older rows and CLI-less producers keep zeros / empty strings: mem_peak_bytes = 0 means "not reported".
ALTER TABLE portal.requests
    ADD COLUMN IF NOT EXISTS mem_peak_bytes      UInt64,                  -- memory_get_peak_usage(false)
    ADD COLUMN IF NOT EXISTS mem_peak_real_bytes UInt64,                  -- memory_get_peak_usage(true): what memory_limit is checked against
    ADD COLUMN IF NOT EXISTS mem_usage_bytes     UInt64,                  -- at the end of the request
    ADD COLUMN IF NOT EXISTS mem_limit_bytes     Int64,                   -- memory_limit; -1 unlimited, 0 not reported
    ADD COLUMN IF NOT EXISTS mem_rss_bytes       UInt64,                  -- Linux only, 0 when unknown
    ADD COLUMN IF NOT EXISTS error_type          LowCardinality(String),  -- E_ERROR, E_CORE_ERROR, E_COMPILE_ERROR; '' = no fatal
    ADD COLUMN IF NOT EXISTS error_message       String,
    ADD COLUMN IF NOT EXISTS error_file          String,
    ADD COLUMN IF NOT EXISTS error_line          UInt32,
    ADD COLUMN IF NOT EXISTS error_oom           UInt8;                   -- 1 when the message is "Allowed memory size of N bytes exhausted"
