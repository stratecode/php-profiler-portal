# ADR 0002: HTTP context, route grouping and schema migrations

Status: accepted · Date: 2026-12-18

## Context

php-profiler now adds an optional `http` block to its `request` message (method, path without query, status,
size, host, optional query keys/headers, and a route template when the application reports one). Goals: most
used calls, error patterns, and the *same call* followed over a period. The extension cannot know
`/orders/{id}` on its own (`php_profiler_set_route()` is opt-in; no framework integration yet), and the
portal's ClickHouse volume already holds data without these columns.

## Decisions

1. **Grouping key.** `http_route_key` = the application's route template if present, otherwise the path with
   numeric segments → `{id}`, UUIDs → `{uuid}` and hex strings of 16+ characters → `{hash}`. Decided with the
   maintainer: template first, normalisation as fallback. The key is computed in Vector (unit-tested with
   `vector test`) and stored, so grouping is a plain `GROUP BY`. The UI marks keys built by normalisation with `~`.
   Limitation: slugs and short non-numeric identifiers (`/users/alice`) are not normalised; the real fix is
   to send the template.
2. **Storage.** Flat columns on `requests` (`http_*`), headers as `Map(String,String)`, query keys as
   `Array(String)`. No separate table: one row per request keeps the per-call aggregation and the
   request list single-table.
3. **Transports.** Vector gets a TCP source (NDJSON) next to UDP; both feed the same pipeline. The `file`
   transport is documented but not wired in compose yet.
4. **Migrations.** `clickhouse/migrations/*.sql`, idempotent (`CREATE … IF NOT EXISTS`,
   `ADD COLUMN IF NOT EXISTS`), applied by a one-shot `migrate` service that `api` and `vector` wait for.
   Replaces the entrypoint init dir, which only ran on an empty volume. Reason: Vector's ClickHouse sink is
   configured with `skip_unknown_fields`, so a stale schema would silently drop the new fields.
5. **Privacy.** Filtering of secrets (authorization, cookies, tokens, query values) belongs to the extension,
   which documents and tests it. The portal stores what it receives and says so in the README and PROTOCOL.

## Consequences

* Verified: Vector unit tests (template wins, normalisation, CLI without `http`), migration on an existing
  volume (350 old requests kept, new columns empty), end-to-end with the extension's own NDJSON sample over TCP.
* Not verified: behaviour with a real framework reporting templates, PHP-FPM, and high cardinality of
  distinct route keys (normalisation bounds it for numeric ids only).
* Old requests have empty HTTP columns and show as `cli` in the UI.
