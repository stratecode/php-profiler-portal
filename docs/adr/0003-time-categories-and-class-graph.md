# 0003. Time categories and class graph from call paths

## Context

The portal showed *which functions* are slow but not *what the time is spent on*:
database, other services, disk or plain CPU. The extension only sends folded call
paths with exact self time (`stacks`), and dedicated `sql` / `io` message types do
not exist yet.

## Decision

Classify every call path by its **leaf frame**, the function that owns the self
time, with an ordered list of regexes (`api/src/breakdown.ts`):

| Category | Leaf functions (examples) |
|---|---|
| Database & cache | `PDO::*`, `PDOStatement::*`, `mysqli_*`, `pg_*`, `oci_*`, `Redis::*`, `Memcached::*` |
| External HTTP & sockets | `curl_*`, `GuzzleHttp\*`, Symfony HttpClient, `fsockopen`, `stream_socket_*`, `stream_select` |
| File I/O | `file_get_contents`, `fopen`, `fread`, `fwrite`, `unlink`, `scandir`, `SplFileObject::*`… |
| Include & compile | `compile: PATH`, `include(…)` / `require(…)` |
| Sleep | `sleep`, `usleep`, `time_nanosleep` |
| PHP code | everything else |

The same rules exist twice, in TypeScript (class graph) and as a ClickHouse
`multiIf(match(lower(leaf), …))` expression (aggregations), and a unit test keeps
them aligned. Nothing new is stored: classification happens at query time, so the
rules can change without a migration and old data is classified too.

The class graph groups frames by the class before `::`, keeps built-ins that wait
on the outside world as their own node, groups the remaining plain functions as
`(functions)`, and weights each caller → callee edge with the time below it.

## Consequences

- Works with today's wire format; precise SQL text, query counts and byte counts still need the future `sql` / `io` messages (ROADMAP). When they arrive they refine these views, they do not replace them.
- It is a heuristic by function name: only leaf names are matched, so a wrapper such as a custom DB class counts as PHP code while the `PDOStatement::execute` inside it counts as database; methods named like built-ins (`Foo::copy`) are not matched because rules anchor on the plain function or class prefix. Wall time includes waiting, so a slow database shows as database time, which is the intent.
- Leaf-only classification cannot attribute time spent in a callback invoked by an internal function to that function (it stays PHP code, which is correct).
- Rules are visible and editable in one file; unknown drivers fall into PHP code until added.
