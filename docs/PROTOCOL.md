# Wire protocol (php-profiler → portal)

Transport: **UDP**, one JSON object per datagram, at most 1400 bytes (the extension's default
`PHP_PROFILER_UDP_MAX`). Every datagram is **self-contained and additive**: there is no reassembly, and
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
