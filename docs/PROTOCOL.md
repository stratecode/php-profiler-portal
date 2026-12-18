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

A kernel OOM-killer `SIGKILL` leaves no PHP error: it can only be noticed as a missing request. The same happens on PHP before 8.2 (checked on 7.4, 8.0 and 8.1): an out-of-memory fatal skips module shutdown, so the extension sends no message at all for that request. From 8.2 the OOM arrives with `error`. When the datagram
would not fit, the extension drops `http` first and then `error`, never `mem`.

## Request identity and loss accounting

* `rid = host:pid:req:ts_ms` identifies one request (the portal builds it in Vector).
* Each received `stacks` datagram gets a random id when it enters Vector. For a request,
  `datagrams` (expected) minus the number of distinct datagram ids stored (received) is the number of
  lost datagrams. The dashboard shows it as *datagram loss*; the request list shows `received/expected`.
* If the `request` datagram itself is lost, the request's stacks are stored but it does not appear in
  the request list or in the latency numbers.

## Not yet in the protocol

The extension also records GC, SQL and I/O data and can write cachegrind/speedscope files. These
are not sent over UDP yet. New message types will be added under new `type` values (see
[ROADMAP](ROADMAP.md)); old portals ignore them.
