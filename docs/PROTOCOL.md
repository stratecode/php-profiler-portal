# Wire protocol (php-profiler → portal)

The sender's reference is `docs/INGEST.md` in [php-profiler](https://github.com/stratecode/php-profiler);
this page describes what the portal accepts and stores.

Transports (all carry the same JSON messages):

| Transport | Portal endpoint | Notes |
|---|---|---|
| `udp://host:port` | `127.0.0.1:9000/udp` | One JSON object per datagram, at most 1400 bytes. Lossy; loss is measured (below). |
| `tcp://host:port` | `127.0.0.1:9001/tcp` | Newline-delimited JSON (NDJSON), no other framing. The extension drops a batch if the portal is unreachable. |
| `file` | not wired in compose | The extension appends NDJSON files; point a Vector `file` source at them if you need zero loss (see the extension's docs). |

Every UDP datagram is **self-contained and additive**: there is no reassembly, and
a lost datagram only loses its slice of one request.

Every message carries `"v": 1` and a `"type"`. Messages with another `v` are dropped; messages with an
unknown `type` are ignored (forward compatibility).

## `stacks`

Folded call stacks of one request with their **exact** self time. A request is split over as many
`stacks` datagrams as needed.

```json
{"v":1,"type":"stacks","app":"shop-web","host":"web-1","pid":1234,"req":17,
 "ts_ms":1797549934263,"unit":"ns",
 "samples":[["{main};Kernel::handle;PDOStatement::execute",1500000],["{main}",150000]]}
```

| Field | Meaning |
|---|---|
| `app` | Script name (the extension derives it from the command). |
| `host`, `pid` | Where the request ran. |
| `req` | Per-process request counter. |
| `ts_ms` | Request end, epoch milliseconds. **Identical in every datagram of one request**, which is what ties them together. `0`/missing → the portal uses arrival time. |
| `samples` | `[stack, self_ns]` pairs. `stack` is `a;b;c`, root first. A stack too long for a datagram is cut from the root side and starts with `...`. |

## `symbols`

Where user functions are declared, so the UI can show class, method, file and line for each frame.

```json
{"v":1,"type":"symbols","app":"shop-web","host":"web-1","pid":1234,"req":17,"ts_ms":1797549934263,
 "fns":[{"n":"Shop\\Orders\\OrderRepository::findWithCustomer","f":"/var/www/shop/src/Orders.php","l":11}]}
```

| Field | Meaning |
|---|---|
| `fns[].n` | Frame text exactly as it appears in `stacks`. |
| `fns[].f`, `fns[].l` | Declaration file and the line where the function starts. |

The extension sends each function once per worker process and repeats everything every 1000 requests, so the portal
keeps the **latest** location per `(app, n)` (`symbols` table, ReplacingMergeTree) and treats a missing symbol as
unknown. Internal functions, `{main}`, `compile: <file>` and `SQL …` frames have none: the UI derives the file from
the `compile:` text and shows internal functions as such.

## `timeline` (opt-in)

The ordered call log of one request, so the UI can show *what ran after what* (stacks alone are aggregated and lose the order).
Only sent when the extension runs with `php_profiler.timeline=on`.

```json
{"v":1,"type":"timeline","app":"shop-web","host":"web-1","pid":1234,"req":17,"ts_ms":1797549934263,"unit":"ns",
 "fns":["{main}","Shop\\Orders\\boot"],"calls":[[0,559708,0,0,0],[14876,346211,1,1,40]]}
```

| Field | Meaning |
|---|---|
| `fns` | Name table of this message (frame text as in `stacks`); every message is self-contained. |
| `calls[]` | `[start_ns, dur_ns, depth, fn_idx, line]`: start relative to the first call, inclusive duration, call depth, index into `fns`, call-site line. |
| `request.timeline` | `{calls, messages, truncated}`: calls kept, messages sent and whether the extension dropped short calls, to detect loss. |

Calls shorter than `timeline_min_us` are dropped and at most `timeline_max_calls` (longest first) are kept, so the log is a
consistent tree of the expensive calls rather than every call. The portal stores one row per call (`timeline_calls`, 30 days)
and serves them ordered by start (`GET /api/requests/timeline?rid=`).

## `request`

One per request, sent after its `stacks`.

```json
{"v":1,"type":"request","app":"shop-web","host":"web-1","pid":1234,"req":17,
 "ts_ms":1797549934263,"wall_ns":2650000,"datagrams":1}
```

`wall_ns` is the sum of all self times. `datagrams` is the number of `stacks` datagrams the extension
sent for this request.

### Optional `http` block

Present only for HTTP requests; **absent** (not `null`) in CLI. Unknown fields are ignored.

```json
"http":{"method":"POST","path":"/orders/42","status":500,"route":"/orders/{id}","content_length":3,
        "host":"shop.test","query_keys":["token","page"],"headers":{"x-request-id":"r-1"}}
```

| Field | Stored as | Meaning |
|---|---|---|
| `method`, `status` | `http_method`, `http_status` | |
| `path` | `http_path` | Path **without** query string. |
| `route` | `http_route` | Route template (`/orders/{id}`) when the application reports it (`php_profiler_set_route()`), else `null`. |
| – | `http_route_key` | **Grouping key** built by the portal: `route` if present, otherwise `path` with numeric segments → `{id}`, UUIDs → `{uuid}`, hex strings of 16+ characters → `{hash}`. So `/orders/42` and `/orders/43` are the same call. |
| `content_length` | `http_bytes` | Only when > 0. |
| `host` | `http_host` | |
| `query` / `query_keys` | `http_query` / `http_query_keys` | Opt-in in the extension (`http_query=full\|keys`). |
| `headers` | `http_headers` | Opt-in allowlist in the extension; values truncated there. |

Privacy: the extension never sends `authorization`, `cookie`, `set-cookie`, `x-api-key`, CSRF tokens and similar
headers, and strips its own trigger parameter. The portal **stores whatever it receives**, so keep the
`http_headers` / `http_query` allowlists in the extension tight. The portal binds to `127.0.0.1` only.

### `mem` and `error` blocks

`mem` is sent with every request (integers, bytes); `error` only when the request ended in a fatal
(`E_ERROR`, `E_CORE_ERROR`, `E_COMPILE_ERROR`). Both are optional for older producers: missing data is stored as 0 / empty.

```json
"mem":{"peak_bytes":34227728,"peak_real_bytes":67108864,"usage_bytes":34220152,"limit_bytes":67108864,"rss_bytes":70176768},
"error":{"type":"E_ERROR","message":"Allowed memory size of 67108864 bytes exhausted (tried to allocate 2097152 bytes)","file":"/app/r.php","line":6}
```

| Field | Stored as | Meaning |
|---|---|---|
| `mem.peak_bytes` | `mem_peak_bytes` | `memory_get_peak_usage(false)`: bytes actually used. |
| `mem.peak_real_bytes` | `mem_peak_real_bytes` | `memory_get_peak_usage(true)`: what `memory_limit` is checked against. This is the value the portal charts and compares with the limit. In a long-lived worker it can carry over a bigger earlier request. |
| `mem.usage_bytes` | `mem_usage_bytes` | At the end of the request. |
| `mem.limit_bytes` | `mem_limit_bytes` | `memory_limit`; `-1` = unlimited, `0` = not reported. |
| `mem.rss_bytes` | `mem_rss_bytes` | Linux only; `0` when unknown. |
| `error.type`, `file`, `line` | `error_type`, `error_file`, `error_line` | |
| `error.message` | `error_message` | Truncated to 512 bytes. |
| – | `error_oom` | `1` when the message starts with `Allowed memory size of`, set by the portal. An uncaught exception is also an `E_ERROR` but not an OOM. |

A kernel OOM-killer `SIGKILL` leaves no PHP error: it can only be noticed as a missing request. The same happens in the **CLI before PHP 8.2** (observed on 7.4; CI shows none on 8.0 and 8.1): an out-of-memory fatal skips module shutdown, so the extension sends no message for that request. Under **PHP-FPM** the OOM is reported with `error`, also on 7.4 (tested by the extension), and from 8.2 the CLI reports it too. When the datagram
would not fit, the extension drops `http` first, then `error`, then the `sql`/`io` totals, never `mem`.

### `sql` and `io` messages and totals

Two further message types per request (`rid` as above, sent before the closing `request`), plus optional totals
on `request`:

```json
{"type":"sql","queries":[{"kind":"execute","sql":"INSERT INTO t VALUES (?, ?)","count":6,"errors":0,"total_ns":20837,"max_ns":10193,"rows":null,"repeated":true,"callers":[{"function":"{main}","line":8,"count":6}]}]}
{"type":"io","ops":[{"function":"curl_exec","calls":4,"errors":1,"time_ns":3648162,"bytes_read":6,"bytes_written":0},{"path":"http://127.0.0.1:18091/a","calls":1,"errors":0,"time_ns":2695339,"bytes_read":2,"bytes_written":0}]}
"sql":{"calls":9,"time_ns":224768,"messages":1}, "io":{"calls":6,"errors":1,"time_ns":3805503,"bytes_read":6,"bytes_written":5,"messages":1}
```

| Source | Stored in | Notes |
|---|---|---|
| `sql.queries[]` | `sql_queries` (one row per statement and kind) | PDO only; statements keep their `?` placeholders (no parameters). `rows: null` is stored as `-1`. `repeated` is the extension's N+1 flag; `callers` is kept as JSON. |
| `io.ops[]` with `function` | `io_ops`, `entry='function'` | Totals per PHP function (`curl_exec`, `file_put_contents`…). |
| `io.ops[]` with `path` | `io_ops`, `entry='path'`, `kind=file\|http`, `target` | The 100 slowest paths/URLs. **Same operations as the function entries: never add the two kinds together.** `target` groups http URLs by normalising numeric, UUID and hash segments (`{id}`, `{uuid}`, `{hash}`). URLs arrive without credentials, query or fragment. |
| `request.sql`, `request.io` | `requests.sql_*`, `io_*` | Per-request totals used by lists and KPIs. |

Limits: `curl_multi` and redirects are not attributed to URLs; SQL is captured only through PDO.

## Request identity and loss accounting

* `rid = host:pid:req:ts_ms` identifies one request (the portal builds it in Vector).
* Each received `stacks` datagram gets a random id when it enters Vector. For a request,
  `datagrams` (expected) minus the number of distinct datagram ids stored (received) is the number of
  lost datagrams. The dashboard shows it as *datagram loss*; the request list shows `received/expected`.
* If the `request` datagram itself is lost, the request's stacks are stored but it does not appear in
  the request list or in the latency numbers.

## Not yet in the protocol

The extension also records GC data and can write cachegrind files; neither is sent yet. New message
types will be added under new `type` values (see [ROADMAP](ROADMAP.md)); old portals ignore them.
