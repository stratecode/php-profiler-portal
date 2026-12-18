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

## Request identity and loss accounting

* `rid = host:pid:req:ts_ms` identifies one request (the portal builds it in Vector).
* Each received `stacks` datagram gets a random id when it enters Vector. For a request,
  `datagrams` (expected) minus the number of distinct datagram ids stored (received) is the number of
  lost datagrams. The dashboard shows it as *datagram loss*; the request list shows `received/expected`.
* If the `request` datagram itself is lost, the request's stacks are stored but it does not appear in
  the request list or in the latency numbers.

## Not yet in the protocol

The extension also records memory, GC, SQL and I/O data and can write cachegrind/speedscope files. These
are not sent over UDP yet. New message types will be added under new `type` values (see
[ROADMAP](ROADMAP.md)); old portals ignore them.
