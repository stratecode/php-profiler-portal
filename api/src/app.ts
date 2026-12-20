import Fastify, { type FastifyInstance } from "fastify";
import websocket from "@fastify/websocket";
import type { Config } from "./config.js";
import type { Store } from "./db.js";
import { LiveHub, parseFilter, type LiveRequest } from "./live.js";
import { BadRange, buckets, chTime, parseRange, type TimeRange } from "./range.js";
import { categoryOf, categorySql, classGraph, summarize, type CategoryRow } from "./breakdown.js";
import { parseSqlFrame } from "./frames.js";
import { buildFlame, functionDetail, functionStats, type FoldedRow } from "./flame.js";

type Q = Record<string, string | undefined>;

const RANGE_QS = {
  range: { type: "string" },
  from: { type: "string" },
  to: { type: "string" },
  app: { type: "string", maxLength: 200 },
} as const;

const MAX_STACK_ROWS = 200_000;
const MAX_TIMELINE_ROWS = 100_000;

export interface App {
  server: FastifyInstance;
  hub: LiveHub;
}

export async function buildApp(cfg: Config, store: Store): Promise<App> {
  const server = Fastify({ logger: process.env.LOG_LEVEL !== "silent" ? { level: process.env.LOG_LEVEL ?? "info" } : false });
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  // Live filter on class/method: the call paths reach ClickHouse ~1 s after the request summary reaches us.
  const hub = new LiveHub(async (ev, term) => {
    for (let attempt = 0; attempt < 6; attempt++) {
      const [r] = await store.query<{ got: number; hits: number }>(
        `SELECT uniqExact(dgram) AS got, countIf(positionCaseInsensitive(stack, {t:String}) > 0) AS hits
         FROM stack_samples WHERE rid = {rid:String}`,
        { t: term, rid: ev.rid },
      );
      if (Number(r?.hits) > 0) return true;
      if (Number(r?.got) >= (ev.datagrams || 1)) return false; // every datagram is stored and none matches
      await sleep(600);
    }
    return false;
  });
  await server.register(websocket);

  server.setErrorHandler((err: Error & { statusCode?: number; validation?: unknown }, req, reply) => {
    if (err instanceof BadRange) return reply.code(400).send({ error: err.message });
    if (err.validation) return reply.code(400).send({ error: err.message });
    req.log.error(err);
    return reply.code(err.statusCode && err.statusCode < 500 ? err.statusCode : 500).send({ error: err.message });
  });

  server.addContentTypeParser("application/x-ndjson", { parseAs: "string" }, (_req, body, done) => done(null, body));

  const win = (q: Q) => {
    const r: TimeRange = parseRange(q);
    return { r, p: { from: chTime(r.fromMs), to: chTime(r.toMs), app: q.app ?? "" } };
  };
  const WHERE = `ts >= {from:DateTime64(3)} AND ts <= {to:DateTime64(3)} AND ({app:String} = '' OR app = {app:String})`;

  server.get("/api/health", async (_req, reply) => {
    const up = await store.ping().catch(() => false);
    return reply.code(up ? 200 : 503).send({ status: up ? "ok" : "degraded", clickhouse: up, live_clients: hub.size });
  });

  server.get("/api/apps", { schema: { querystring: { type: "object", properties: RANGE_QS } } }, async (req) => {
    const { p } = win(req.query as Q);
    const rows = await store.query(
      `SELECT app, count() AS requests, max(ts) AS last_seen, quantile(0.95)(wall_ns) AS p95_ns
       FROM requests WHERE ts >= {from:DateTime64(3)} AND ts <= {to:DateTime64(3)}
       GROUP BY app ORDER BY requests DESC`,
      p,
    );
    return { apps: rows };
  });

  server.get("/api/overview", { schema: { querystring: { type: "object", properties: RANGE_QS } } }, async (req) => {
    const { r, p } = win(req.query as Q);
    const [kpi] = await store.query<Record<string, number>>(
      `SELECT count() AS requests, quantile(0.5)(wall_ns) AS p50_ns, quantile(0.95)(wall_ns) AS p95_ns,
              quantile(0.99)(wall_ns) AS p99_ns, avg(wall_ns) AS avg_ns, max(wall_ns) AS max_ns,
              sum(datagrams) AS datagrams_expected,
              countIf(http_method != '') AS http_requests,
              countIf(http_status >= 500) AS errors_5xx,
              countIf(http_status >= 400 AND http_status < 500) AS errors_4xx,
              quantileIf(0.95)(mem_peak_real_bytes, mem_peak_real_bytes > 0) AS mem_p95_bytes,
              max(mem_peak_real_bytes) AS mem_max_bytes,
              countIf(mem_peak_real_bytes > 0) AS mem_requests,
              maxIf(mem_peak_real_bytes / mem_limit_bytes, mem_limit_bytes > 0) AS mem_max_ratio,
              countIf(error_type != '') AS fatals,
              countIf(error_oom = 1) AS ooms,
              sum(sql_calls) AS x_sql_calls, sum(sql_time_ns) AS x_sql_time, countIf(sql_calls > 0) AS x_sql_requests,
              sum(io_calls) AS x_io_calls, sum(io_errors) AS x_io_errors, sum(io_time_ns) AS x_io_time, countIf(io_calls > 0) AS x_io_requests
       FROM requests WHERE ${WHERE}`,
      p,
    );
    const [n1] = await store.query<{ n1_requests: number }>(
      `SELECT uniqExactIf(rid, repeated = 1) AS n1_requests FROM sql_queries WHERE ${WHERE}`,
      p,
    );
    const [recv] = await store.query<{ received: number; stacks: number }>(
      `SELECT uniqExact(dgram) AS received, count() AS stacks FROM stack_samples WHERE ${WHERE}`,
      p,
    );
    const series = await store.query<{ t: number; requests: number; p50_ns: number; p95_ns: number; p99_ns: number; errors: number; mem_p95_bytes: number; ooms: number }>(
      `SELECT intDiv(toUnixTimestamp(ts), {step:UInt32}) * {step:UInt32} AS t, count() AS requests,
              quantile(0.5)(wall_ns) AS p50_ns, quantile(0.95)(wall_ns) AS p95_ns, quantile(0.99)(wall_ns) AS p99_ns,
              countIf(http_status >= 500) AS errors,
              quantileIf(0.95)(mem_peak_real_bytes, mem_peak_real_bytes > 0) AS mem_p95_bytes, countIf(error_oom = 1) AS ooms
       FROM requests WHERE ${WHERE} GROUP BY t ORDER BY t`,
      { ...p, step: r.step },
    );
    const byT = new Map(series.map((s) => [Number(s.t), s]));
    const filled = buckets(r).map((t) => byT.get(t) ?? { t, requests: 0, p50_ns: 0, p95_ns: 0, p99_ns: 0, errors: 0, mem_p95_bytes: 0, ooms: 0 });
    const expected = kpi?.datagrams_expected ?? 0;
    const received = recv?.received ?? 0;
    return {
      from: r.fromMs,
      to: r.toMs,
      step: r.step,
      kpi: {
        ...kpi,
        sql_calls: kpi?.x_sql_calls ?? 0, sql_time_ns: kpi?.x_sql_time ?? 0, sql_requests: kpi?.x_sql_requests ?? 0,
        io_calls: kpi?.x_io_calls ?? 0, io_errors: kpi?.x_io_errors ?? 0, io_time_ns: kpi?.x_io_time ?? 0, io_requests: kpi?.x_io_requests ?? 0,
        n1_requests: n1?.n1_requests ?? 0, datagrams_received: received, datagrams_lost: Math.max(0, expected - received), stacks: recv?.stacks ?? 0 },
      series: filled,
    };
  });

  server.get(
    "/api/requests",
    {
      schema: {
        querystring: {
          type: "object",
          properties: {
            ...RANGE_QS,
            sort: { type: "string", enum: ["ts", "wall_ns", "mem"] },
            limit: { type: "integer", minimum: 1, maximum: 200, default: 50 },
            offset: { type: "integer", minimum: 0, default: 0 },
            min_ms: { type: "number", minimum: 0, default: 0 },
            method: { type: "string", maxLength: 16 },
            status: { type: "string", pattern: "^([1-5]xx|[1-5][0-9][0-9])$" },
            route: { type: "string", maxLength: 1000 },
            error: { type: "string", enum: ["", "fatal", "oom"] },
          },
        },
      },
    },
    async (req) => {
      const q = req.query as Q & { sort?: string; limit?: number; offset?: number; min_ms?: number };
      const { p } = win(q);
      const sort = q.sort === "wall_ns" ? "wall_ns" : q.sort === "mem" ? "mem_peak_real_bytes" : "ts";
      const st = q.status ?? "";
      const params = {
        ...p, limit: q.limit ?? 50, offset: q.offset ?? 0, min_ns: Math.round((q.min_ms ?? 0) * 1e6),
        method: q.method ?? "", route: q.route ?? "", err: q.error ?? "",
        st_lo: st.endsWith("xx") ? Number(st[0]) * 100 : Number(st || 0),
        st_hi: st.endsWith("xx") ? Number(st[0]) * 100 + 99 : Number(st || 0),
      };
      const cond = `${WHERE} AND wall_ns >= {min_ns:UInt64}
        AND ({method:String} = '' OR http_method = {method:String})
        AND ({route:String} = '' OR http_route_key = {route:String})
        AND ({err:String} = '' OR ({err:String} = 'fatal' AND error_type != '') OR ({err:String} = 'oom' AND error_oom = 1))
        AND ({st_lo:UInt16} = 0 OR (http_status >= {st_lo:UInt16} AND http_status <= {st_hi:UInt16}))`;
      const [total] = await store.query<{ n: number }>(`SELECT count() AS n FROM requests WHERE ${cond}`, params);
      const rows = await store.query<Record<string, unknown> & { rid: string }>(
        `SELECT ts, app, host, pid, req, rid, wall_ns, datagrams, http_method, http_path, http_route_key, http_status,
                mem_peak_real_bytes, mem_limit_bytes, error_type, error_oom, sql_calls, sql_time_ns, io_calls, io_time_ns
         FROM requests WHERE ${cond}
         ORDER BY ${sort} DESC LIMIT {limit:UInt32} OFFSET {offset:UInt32}`,
        params,
      );
      const got = rows.length
        ? await store.query<{ rid: string; received: number; stacks: number }>(
            `SELECT rid, uniqExact(dgram) AS received, count() AS stacks FROM stack_samples
             WHERE rid IN {rids:Array(String)} AND ${WHERE} GROUP BY rid`,
            { ...p, rids: rows.map((r) => r.rid) },
          )
        : [];
      const g = new Map(got.map((x) => [x.rid, x]));
      return {
        total: total?.n ?? 0,
        requests: rows.map((r) => ({ ...r, datagrams_received: g.get(r.rid)?.received ?? 0, stacks: g.get(r.rid)?.stacks ?? 0 })),
      };
    },
  );

  server.get("/api/requests/detail", { schema: { querystring: { type: "object", required: ["rid"], properties: { rid: { type: "string", maxLength: 400 } } } } }, async (req, reply) => {
    const { rid } = req.query as { rid: string };
    const [meta] = await store.query(
      `SELECT ts, app, host, pid, req, rid, wall_ns, datagrams, http_method, http_path, http_route, http_route_key,
              http_status, http_bytes, http_host, http_query, http_query_keys, http_headers,
              mem_peak_bytes, mem_peak_real_bytes, mem_usage_bytes, mem_limit_bytes, mem_rss_bytes,
              error_type, error_message, error_file, error_line, error_oom,
              sql_calls, sql_time_ns, sql_messages, io_calls, io_errors, io_time_ns, io_bytes_read, io_bytes_written, io_messages,
              timeline_calls, timeline_messages, timeline_truncated
       FROM requests WHERE rid = {rid:String} LIMIT 1`,
      { rid },
    );
    const rows = await store.query<{ stack: string; ns: number }>(
      `SELECT stack, sum(self_ns) AS ns FROM stack_samples WHERE rid = {rid:String} GROUP BY stack LIMIT ${MAX_STACK_ROWS}`,
      { rid },
    );
    if (!meta && rows.length === 0) return reply.code(404).send({ error: "request not found" });
    const [recv] = await store.query<{ received: number }>(
      `SELECT uniqExact(dgram) AS received FROM stack_samples WHERE rid = {rid:String}`,
      { rid },
    );
    return {
      request: meta ?? null,
      datagrams_received: recv?.received ?? 0,
      queries: await store.query(
        `SELECT kind, sql, calls, errors, total_ns, max_ns, rows, repeated, callers FROM sql_queries WHERE rid = {rid:String} ORDER BY total_ns DESC LIMIT 500`,
        { rid },
      ),
      io: await store.query(
        `SELECT entry, kind, fn, path, calls, errors, time_ns, bytes_read, bytes_written FROM io_ops WHERE rid = {rid:String} ORDER BY entry, time_ns DESC LIMIT 500`,
        { rid },
      ),
      total_ns: rows.reduce((a, r) => a + r.ns, 0),
      flame: buildFlame(rows, 0.0002),
      functions: functionStats(rows).slice(0, 200),
    };
  });

  // The request's calls in execution order (only when the extension ran with php_profiler.timeline=on).
  server.get(
    "/api/requests/timeline",
    { schema: { querystring: { type: "object", required: ["rid"], properties: { rid: { type: "string", maxLength: 400 } } } } },
    async (req) => {
      const { rid } = req.query as { rid: string };
      const rows = await store.query<{ start_ns: number; dur_ns: number; depth: number; fn: string; line: number }>(
        `SELECT start_ns, dur_ns, depth, fn, line FROM timeline_calls WHERE rid = {rid:String}
         ORDER BY start_ns, depth LIMIT ${MAX_TIMELINE_ROWS}`,
        { rid },
      );
      const [meta] = await store.query<{ timeline_calls: number; timeline_truncated: number }>(
        `SELECT timeline_calls, timeline_truncated FROM requests WHERE rid = {rid:String} LIMIT 1`,
        { rid },
      );
      return {
        expected: Number(meta?.timeline_calls ?? 0),
        truncated: Number(meta?.timeline_truncated ?? 0) === 1,
        calls: rows.map((r) => ({
          start_ns: Number(r.start_ns), dur_ns: Number(r.dur_ns), depth: Number(r.depth), fn: r.fn, line: Number(r.line), cat: categoryOf(r.fn),
        })),
      };
    },
  );

  // --- where the time goes: categories and class graph ----------------------
  const SCOPE_QS = {
    ...RANGE_QS,
    rid: { type: "string", maxLength: 300 },
    route: { type: "string", maxLength: 1000 },
    method: { type: "string", maxLength: 16 },
  } as const;
  /** Rows of stack_samples for one request, one route (over the window) or everything in the window. */
  const scope = (q: Q) => {
    const { p } = win(q);
    const params = { ...p, rid: q.rid ?? "", route: q.route ?? "", method: q.method ?? "" };
    if (q.rid) return { params, cond: `rid = {rid:String}` };
    if (q.route) {
      return {
        params,
        cond: `${WHERE} AND rid IN (SELECT rid FROM requests WHERE ${WHERE} AND http_route_key = {route:String}
                 AND ({method:String} = '' OR http_method = {method:String}))`,
      };
    }
    return { params, cond: WHERE };
  };
  const CAT = categorySql("leaf");

  server.get("/api/breakdown", { schema: { querystring: { type: "object", properties: SCOPE_QS } } }, async (req) => {
    const { params, cond } = scope(req.query as Q);
    const rows = await store.query<CategoryRow>(
      `SELECT ${CAT} AS cat, leaf, sum(self_ns) AS ns FROM stack_samples WHERE ${cond} GROUP BY cat, leaf LIMIT ${MAX_STACK_ROWS}`,
      params,
    );
    return summarize(rows);
  });

  server.get(
    "/api/breakdown/routes",
    {
      schema: {
        querystring: {
          type: "object",
          properties: { ...RANGE_QS, method: { type: "string", maxLength: 16 }, limit: { type: "integer", minimum: 1, maximum: 50, default: 10 } },
        },
      },
    },
    async (req) => {
      const q = req.query as Q & { limit?: number };
      const { p } = win(q);
      const rows = await store.query<{ x_method: string; x_route: string; x_cat: string; x_ns: number }>(
        `SELECT r.m AS x_method, r.k AS x_route, ${CAT} AS x_cat, sum(s.self_ns) AS x_ns
         FROM stack_samples AS s
         INNER JOIN (SELECT rid, http_method AS m, http_route_key AS k FROM requests
                     WHERE ${WHERE} AND http_method != '' AND ({method:String} = '' OR http_method = {method:String})) AS r
           ON s.rid = r.rid
         WHERE s.ts >= {from:DateTime64(3)} AND s.ts <= {to:DateTime64(3)}
         GROUP BY x_method, x_route, x_cat LIMIT ${MAX_STACK_ROWS}`,
        { ...p, method: q.method ?? "" },
      );
      const by = new Map<string, { method: string; route: string; rows: CategoryRow[] }>();
      for (const r of rows) {
        const k = `${r.x_method} ${r.x_route}`;
        const e = by.get(k) ?? { method: r.x_method, route: r.x_route, rows: [] };
        e.rows.push({ cat: r.x_cat, leaf: "", ns: r.x_ns });
        by.set(k, e);
      }
      const routes = [...by.values()]
        .map((e) => ({ method: e.method, route: e.route, ...summarize(e.rows, 0) }))
        .sort((a, b) => b.total_ns - a.total_ns)
        .slice(0, q.limit ?? 10);
      return { routes };
    },
  );

  server.get("/api/classes", { schema: { querystring: { type: "object", properties: { ...SCOPE_QS, max_nodes: { type: "integer", minimum: 1, maximum: 2000, default: 30 } } } } }, async (req) => {
    const { params, cond } = scope(req.query as Q);
    const rows = await store.query<{ stack: string; ns: number }>(
      `SELECT stack, sum(self_ns) AS ns FROM stack_samples WHERE ${cond} GROUP BY stack ORDER BY ns DESC LIMIT ${MAX_STACK_ROWS}`,
      params,
    );
    return classGraph(rows, (req.query as { max_nodes?: number }).max_nodes ?? 30);
  });

  // --- SQL queries and I/O (from the extension's `sql` and `io` messages) -----
  server.get(
    "/api/sql",
    {
      schema: {
        querystring: {
          type: "object",
          properties: {
            ...RANGE_QS,
            sort: { type: "string", enum: ["total_ns", "calls", "max_ns", "avg_ns", "errors", "requests", "repeated"] },
            kind: { type: "string", enum: ["", "exec", "prepare", "execute", "query"] },
            repeated: { type: "string", enum: ["", "1"] },
            q: { type: "string", maxLength: 200 },
            limit: { type: "integer", minimum: 1, maximum: 500, default: 100 },
          },
        },
      },
    },
    async (req) => {
      const q = req.query as Q & { sort?: string; limit?: number; kind?: string; repeated?: string };
      const { p } = win(q);
      const sort = { total_ns: "x_total", calls: "x_calls", max_ns: "x_max", avg_ns: "x_avg", errors: "x_errors", requests: "x_requests", repeated: "x_repeated" }[q.sort ?? ""] ?? "x_total";
      const rows = await store.query<Record<string, number | string>>(
        `SELECT sql AS x_sql, kind AS x_kind, sum(calls) AS x_calls, sum(total_ns) AS x_total, max(max_ns) AS x_max,
                x_total / x_calls AS x_avg, sum(errors) AS x_errors, uniqExact(rid) AS x_requests,
                uniqExactIf(rid, repeated = 1) AS x_repeated, max(calls) AS x_max_calls, max(ts) AS x_last
         FROM sql_queries
         WHERE ${WHERE} AND ({kind:String} = '' OR kind = {kind:String})
           AND ({q:String} = '' OR positionCaseInsensitive(sql, {q:String}) > 0)
         GROUP BY x_sql, x_kind
         HAVING ({rep:String} = '' OR x_repeated > 0)
         ORDER BY ${sort} DESC, x_total DESC LIMIT {limit:UInt32}`,
        { ...p, kind: q.kind ?? "", q: q.q ?? "", rep: q.repeated ?? "", limit: q.limit ?? 100 },
      );
      return {
        queries: rows.map((r) => ({
          sql: r.x_sql, kind: r.x_kind, calls: r.x_calls, total_ns: r.x_total, max_ns: r.x_max, avg_ns: r.x_avg,
          errors: r.x_errors, requests: r.x_requests, repeated_requests: r.x_repeated,
          max_calls_per_request: r.x_max_calls, last_seen: r.x_last,
        })),
      };
    },
  );

  server.get(
    "/api/sql/detail",
    { schema: { querystring: { type: "object", required: ["sql"], properties: { ...RANGE_QS, sql: { type: "string", maxLength: 20000 }, kind: { type: "string", maxLength: 16 } } } } },
    async (req) => {
      const q = req.query as Q & { sql: string; kind?: string };
      const { p } = win(q);
      const params = { ...p, sql: q.sql, kind: q.kind ?? "" };
      const cond = `${WHERE} AND sql = {sql:String} AND ({kind:String} = '' OR kind = {kind:String})`;
      const [sumRow] = await store.query<Record<string, number>>(
        `SELECT sum(calls) AS x_calls, sum(total_ns) AS x_total, max(max_ns) AS x_max, sum(errors) AS x_errors,
                uniqExact(rid) AS x_requests, uniqExactIf(rid, repeated = 1) AS x_repeated, max(calls) AS x_max_calls
         FROM sql_queries WHERE ${cond}`,
        params,
      );
      const callerRows = await store.query<{ callers: string }>(`SELECT callers FROM sql_queries WHERE ${cond} ORDER BY total_ns DESC LIMIT 2000`, params);
      const callers = new Map<string, { function: string; line: number; count: number }>();
      for (const r of callerRows) {
        try {
          for (const c of JSON.parse(r.callers) as { function: string; line: number; count: number }[]) {
            const k = `${c.function}:${c.line}`;
            const e = callers.get(k) ?? { function: c.function, line: c.line, count: 0 };
            e.count += Number(c.count) || 0;
            callers.set(k, e);
          }
        } catch {
          /* a malformed callers field is skipped */
        }
      }
      const reqRows = await store.query<Record<string, string | number>>(
        `SELECT s.rid AS x_rid, s.ts AS x_ts, s.calls AS x_calls, s.total_ns AS x_total, s.max_ns AS x_max, s.repeated AS x_repeated,
                r.http_method AS x_method, r.http_path AS x_path, r.http_status AS x_status
         FROM sql_queries AS s LEFT JOIN requests AS r ON s.rid = r.rid
         WHERE s.ts >= {from:DateTime64(3)} AND s.ts <= {to:DateTime64(3)} AND ({app:String} = '' OR s.app = {app:String})
           AND s.sql = {sql:String} AND ({kind:String} = '' OR s.kind = {kind:String})
         ORDER BY x_total DESC LIMIT 15`,
        params,
      );
      const requests = reqRows.map((r) => ({
        rid: r.x_rid, ts: r.x_ts, calls: r.x_calls, total_ns: r.x_total, max_ns: r.x_max, repeated: r.x_repeated,
        http_method: r.x_method, http_path: r.x_path, http_status: r.x_status,
      }));
      const summary = {
        calls: sumRow?.x_calls ?? 0, total_ns: sumRow?.x_total ?? 0, max_ns: sumRow?.x_max ?? 0, errors: sumRow?.x_errors ?? 0,
        requests: sumRow?.x_requests ?? 0, repeated_requests: sumRow?.x_repeated ?? 0, max_calls_per_request: sumRow?.x_max_calls ?? 0,
      };
      return { summary, callers: [...callers.values()].sort((a, b) => b.count - a.count).slice(0, 20), requests };
    },
  );

  server.get(
    "/api/io",
    {
      schema: {
        querystring: {
          type: "object",
          properties: {
            ...RANGE_QS,
            kind: { type: "string", enum: ["file", "http"] },
            sort: { type: "string", enum: ["time_ns", "calls", "errors", "bytes_read", "bytes_written", "requests"] },
            q: { type: "string", maxLength: 200 },
            limit: { type: "integer", minimum: 1, maximum: 500, default: 100 },
          },
        },
      },
    },
    async (req) => {
      const q = req.query as Q & { kind?: string; sort?: string; limit?: number };
      const { p } = win(q);
      const sort = { time_ns: "x_time", calls: "x_calls", errors: "x_errors", bytes_read: "x_read", bytes_written: "x_written", requests: "x_requests" }[q.sort ?? ""] ?? "x_time";
      const rows = await store.query<Record<string, number | string>>(
        `SELECT target AS x_target, any(kind) AS x_kind, sum(calls) AS x_calls, sum(errors) AS x_errors, sum(time_ns) AS x_time,
                x_time / x_calls AS x_avg, max(time_ns / calls) AS x_worst, sum(bytes_read) AS x_read, sum(bytes_written) AS x_written,
                uniqExact(rid) AS x_requests, max(ts) AS x_last
         FROM io_ops
         WHERE ${WHERE} AND entry = 'path' AND ({kind:String} = '' OR kind = {kind:String})
           AND ({q:String} = '' OR positionCaseInsensitive(path, {q:String}) > 0)
         GROUP BY x_target ORDER BY ${sort} DESC, x_time DESC LIMIT {limit:UInt32}`,
        { ...p, kind: q.kind ?? "", q: q.q ?? "", limit: q.limit ?? 100 },
      );
      const fns = await store.query<Record<string, number | string>>(
        `SELECT fn AS x_fn, sum(calls) AS x_calls, sum(errors) AS x_errors, sum(time_ns) AS x_time,
                sum(bytes_read) AS x_read, sum(bytes_written) AS x_written, uniqExact(rid) AS x_requests
         FROM io_ops WHERE ${WHERE} AND entry = 'function' GROUP BY x_fn ORDER BY x_time DESC LIMIT 50`,
        p,
      );
      return {
        targets: rows.map((r) => ({
          target: r.x_target, kind: r.x_kind, calls: r.x_calls, errors: r.x_errors, time_ns: r.x_time, avg_ns: r.x_avg,
          worst_ns: r.x_worst, bytes_read: r.x_read, bytes_written: r.x_written, requests: r.x_requests, last_seen: r.x_last,
        })),
        functions: fns.map((r) => ({
          function: r.x_fn, calls: r.x_calls, errors: r.x_errors, time_ns: r.x_time, bytes_read: r.x_read,
          bytes_written: r.x_written, requests: r.x_requests,
        })),
      };
    },
  );

  // --- routes: the same HTTP call grouped over time ------------------------
  const HTTP = `http_method != ''`;

  server.get(
    "/api/routes",
    {
      schema: {
        querystring: {
          type: "object",
          properties: {
            ...RANGE_QS,
            sort: { type: "string", enum: ["requests", "p95_ns", "errors", "error_rate", "total_ns"] },
            method: { type: "string", maxLength: 16 },
            q: { type: "string", maxLength: 200 },
            limit: { type: "integer", minimum: 1, maximum: 500, default: 100 },
          },
        },
      },
    },
    async (req) => {
      const q = req.query as Q & { sort?: string; limit?: number; method?: string };
      const { p } = win(q);
      const sort = { requests: "x_requests", p95_ns: "x_p95", errors: "x_5xx", error_rate: "x_rate", total_ns: "x_total" }[q.sort ?? ""] ?? "x_requests";
      const rows = await store.query<Record<string, number | string>>(
        `SELECT http_method AS x_method, http_route_key AS x_route, count() AS x_requests,
                quantile(0.5)(wall_ns) AS x_p50, quantile(0.95)(wall_ns) AS x_p95, quantile(0.99)(wall_ns) AS x_p99,
                sum(wall_ns) AS x_total,
                countIf(http_status >= 500) AS x_5xx,
                countIf(http_status >= 400 AND http_status < 500) AS x_4xx,
                x_5xx / x_requests AS x_rate,
                avgIf(http_bytes, http_bytes > 0) AS x_bytes,
                max(ts) AS x_last,
                countIf(http_route != '') AS x_with_template,
                quantileIf(0.95)(mem_peak_real_bytes, mem_peak_real_bytes > 0) AS x_mem_p95,
                max(mem_peak_real_bytes) AS x_mem_max,
                countIf(error_oom = 1) AS x_ooms,
                avgIf(sql_calls, sql_calls > 0) AS x_sql_avg, max(sql_calls) AS x_sql_max
         FROM requests
         WHERE ${WHERE} AND ${HTTP} AND ({method:String} = '' OR http_method = {method:String})
           AND ({q:String} = '' OR positionCaseInsensitive(http_route_key, {q:String}) > 0)
         GROUP BY x_method, x_route ORDER BY ${sort} DESC, x_requests DESC LIMIT {limit:UInt32}`,
        { ...p, method: q.method ?? "", q: q.q ?? "", limit: q.limit ?? 100 },
      );
      return {
        routes: rows.map((r) => ({
          method: r.x_method, route: r.x_route, requests: r.x_requests,
          p50_ns: r.x_p50, p95_ns: r.x_p95, p99_ns: r.x_p99, total_ns: r.x_total,
          errors_5xx: r.x_5xx, errors_4xx: r.x_4xx, error_rate: r.x_rate,
          avg_bytes: r.x_bytes, last_seen: r.x_last,
          mem_p95_bytes: r.x_mem_p95, mem_max_bytes: r.x_mem_max, ooms: r.x_ooms, sql_avg_calls: r.x_sql_avg, sql_max_calls: r.x_sql_max,
          // false when the grouping key came from path normalisation instead of the app's template
          from_template: Number(r.x_with_template) === Number(r.x_requests),
        })),
      };
    },
  );

  server.get(
    "/api/routes/detail",
    {
      schema: {
        querystring: {
          type: "object",
          required: ["route"],
          properties: { ...RANGE_QS, method: { type: "string", maxLength: 16 }, route: { type: "string", maxLength: 1000 } },
        },
      },
    },
    async (req) => {
      const q = req.query as Q & { route: string; method?: string };
      const { r, p } = win(q);
      const params = { ...p, route: q.route, method: q.method ?? "" };
      const cond = `${WHERE} AND http_route_key = {route:String} AND ({method:String} = '' OR http_method = {method:String})`;
      const series = await store.query<{ t: number; requests: number; p50_ns: number; p95_ns: number; errors: number; client_errors: number; mem_p95_bytes: number }>(
        `SELECT intDiv(toUnixTimestamp(ts), {step:UInt32}) * {step:UInt32} AS t, count() AS requests,
                quantile(0.5)(wall_ns) AS p50_ns, quantile(0.95)(wall_ns) AS p95_ns,
                countIf(http_status >= 500) AS errors, countIf(http_status >= 400 AND http_status < 500) AS client_errors,
                quantileIf(0.95)(mem_peak_real_bytes, mem_peak_real_bytes > 0) AS mem_p95_bytes
         FROM requests WHERE ${cond} GROUP BY t ORDER BY t`,
        { ...params, step: r.step },
      );
      const byT = new Map(series.map((s) => [Number(s.t), s]));
      const filled = buckets(r).map((t) => byT.get(t) ?? { t, requests: 0, p50_ns: 0, p95_ns: 0, errors: 0, client_errors: 0, mem_p95_bytes: 0 });
      const [summary] = await store.query<Record<string, number>>(
        `SELECT count() AS requests, quantile(0.5)(wall_ns) AS p50_ns, quantile(0.95)(wall_ns) AS p95_ns,
                quantile(0.99)(wall_ns) AS p99_ns, max(wall_ns) AS max_ns, sum(wall_ns) AS total_ns,
                countIf(http_status >= 500) AS errors_5xx, countIf(http_status >= 400 AND http_status < 500) AS errors_4xx,
                avgIf(http_bytes, http_bytes > 0) AS avg_bytes,
                quantileIf(0.95)(mem_peak_real_bytes, mem_peak_real_bytes > 0) AS mem_p95_bytes,
                max(mem_peak_real_bytes) AS mem_max_bytes,
                countIf(mem_peak_real_bytes > 0) AS mem_requests,
                maxIf(mem_peak_real_bytes / mem_limit_bytes, mem_limit_bytes > 0) AS mem_max_ratio,
                countIf(error_type != '') AS fatals,
                countIf(error_oom = 1) AS ooms
         FROM requests WHERE ${cond}`,
        params,
      );
      const statuses = await store.query(
        `SELECT http_status AS status, count() AS requests, quantile(0.95)(wall_ns) AS p95_ns
         FROM requests WHERE ${cond} GROUP BY status ORDER BY requests DESC`,
        params,
      );
      const paths = await store.query(
        `SELECT http_path AS path, count() AS requests, avg(wall_ns) AS avg_ns
         FROM requests WHERE ${cond} GROUP BY path ORDER BY requests DESC LIMIT 10`,
        params,
      );
      const queryKeys = await store.query(
        `SELECT k AS key, count() AS requests FROM requests ARRAY JOIN http_query_keys AS k
         WHERE ${cond} GROUP BY key ORDER BY requests DESC LIMIT 15`,
        params,
      );
      const slowest = await store.query(
        `SELECT rid, ts, wall_ns, http_status AS status, http_path AS path FROM requests WHERE ${cond}
         ORDER BY wall_ns DESC LIMIT 10`,
        params,
      );
      const errors = await store.query(
        `SELECT rid, ts, wall_ns, http_status AS status, http_path AS path, error_type, error_oom, error_message
         FROM requests WHERE ${cond} AND http_status >= 500
         ORDER BY ts DESC LIMIT 10`,
        params,
      );
      return { summary, series: filled, step: r.step, statuses, paths, query_keys: queryKeys, slowest, errors };
    },
  );

  server.get(
    "/api/functions",
    {
      schema: {
        querystring: {
          type: "object",
          properties: {
            ...RANGE_QS,
            sort: { type: "string", enum: ["self_ns", "incl_ns", "requests"] },
            limit: { type: "integer", minimum: 1, maximum: 500, default: 100 },
            q: { type: "string", maxLength: 200 },
          },
        },
      },
    },
    async (req) => {
      const q = req.query as Q & { sort?: string; limit?: number };
      const { p } = win(q);
      // Output aliases must not shadow column names (self_ns, ts, app) used inside aggregates.
      const sort = { self_ns: "x_self", incl_ns: "x_incl", requests: "x_requests" }[q.sort ?? ""] ?? "x_self";
      const rows = await store.query<{ name: string; x_incl: number; x_self: number; x_requests: number }>(
        `SELECT fn AS name, sum(self_ns) AS x_incl, sumIf(self_ns, fn = leaf) AS x_self, uniqExact(rid) AS x_requests
         FROM stack_samples ARRAY JOIN arrayDistinct(splitByChar(';', stack)) AS fn
         WHERE ${WHERE} AND ({q:String} = '' OR positionCaseInsensitive(fn, {q:String}) > 0)
         GROUP BY fn ORDER BY ${sort} DESC LIMIT {limit:UInt32}`,
        { ...p, q: q.q ?? "", limit: q.limit ?? 100 },
      );
      return { functions: rows.map((r) => ({ name: r.name, self_ns: r.x_self, incl_ns: r.x_incl, requests: r.x_requests })) };
    },
  );

  server.get(
    "/api/functions/detail",
    { schema: { querystring: { type: "object", required: ["name"], properties: { ...RANGE_QS, name: { type: "string", maxLength: 1000 } } } } },
    async (req) => {
      const q = req.query as Q & { name: string };
      const { p } = win(q);
      const rows = await store.query<FoldedRow & { ns: number }>(
        `SELECT stack, sum(self_ns) AS ns FROM stack_samples
         WHERE ${WHERE} AND has(splitByChar(';', stack), {fn:String}) GROUP BY stack LIMIT ${MAX_STACK_ROWS}`,
        { ...p, fn: q.name },
      );
      const slow = await store.query<{ rid: string; x_app: string; x_ts: string; x_ns: number }>(
        `SELECT rid, any(app) AS x_app, any(ts) AS x_ts, sum(self_ns) AS x_ns FROM stack_samples
         WHERE ${WHERE} AND has(splitByChar(';', stack), {fn:String}) GROUP BY rid ORDER BY x_ns DESC LIMIT 10`,
        { ...p, fn: q.name },
      );
      // A SQL frame's name is cut; the full statements live in sql_queries (the extension sends up to 1024 bytes).
      const sf = parseSqlFrame(q.name);
      const statements = sf
        ? await store.query<{ x_kind: string; x_sql: string; x_calls: number; x_total: number; x_max: number }>(
            `SELECT kind AS x_kind, sql AS x_sql, sum(calls) AS x_calls, sum(total_ns) AS x_total, max(max_ns) AS x_max
             FROM sql_queries
             WHERE ${WHERE} AND (kind = 'prepare') = {prep:UInt8} AND startsWith(sql, {prefix:String})
             GROUP BY x_kind, x_sql ORDER BY x_total DESC LIMIT 10`,
            { ...p, prep: sf.prepare ? 1 : 0, prefix: sf.prefix },
          )
        : [];
      return {
        ...functionDetail(rows, q.name),
        slowest_requests: slow.map((r) => ({ rid: r.rid, app: r.x_app, ts: r.x_ts, ns: r.x_ns })),
        statements: statements.map((r) => ({ kind: r.x_kind, sql: r.x_sql, calls: r.x_calls, total_ns: r.x_total, max_ns: r.x_max })),
      };
    },
  );

  // Where user functions are declared (from the extension's `symbols` messages), latest report wins.
  server.get(
    "/api/symbols",
    { schema: { querystring: { type: "object", properties: { app: { type: "string", maxLength: 200 } } } } },
    async (req) => {
      const q = req.query as Q;
      const rows = await store.query<{ x_name: string; x_file: string; x_line: number }>(
        `SELECT name AS x_name, argMax(file, ts) AS x_file, argMax(line, ts) AS x_line FROM symbols
         WHERE ({app:String} = '' OR app = {app:String}) GROUP BY x_name LIMIT 100000`,
        { app: q.app ?? "" },
      );
      return { symbols: rows.map((r) => [r.x_name, r.x_file, Number(r.x_line)]) };
    },
  );

  server.get("/api/flame", { schema: { querystring: { type: "object", properties: RANGE_QS } } }, async (req) => {
    const { p } = win(req.query as Q);
    const rows = await store.query<{ stack: string; ns: number }>(
      `SELECT stack, sum(self_ns) AS ns FROM stack_samples WHERE ${WHERE} GROUP BY stack ORDER BY ns DESC LIMIT ${MAX_STACK_ROWS}`,
      p,
    );
    return { flame: buildFlame(rows), paths: rows.length };
  });

  // --- live feed ---------------------------------------------------------
  server.get("/api/ws", { websocket: true }, (socket, req) => {
    const url = new URL(req.url, "http://x");
    hub.add(socket, parseFilter(Object.fromEntries(url.searchParams)));
  });

  // Vector pushes freshly stored requests here (NDJSON). Not proxied by the UI container.
  server.post("/internal/events", async (req, reply) => {
    if (req.headers["x-ingest-token"] !== cfg.ingestToken) return reply.code(401).send({ error: "bad token" });
    let n = 0;
    for (const line of String(req.body ?? "").split("\n")) {
      if (!line.trim()) continue;
      try {
        hub.broadcast(JSON.parse(line) as LiveRequest);
        n++;
      } catch {
        /* skip malformed line */
      }
    }
    return { accepted: n };
  });

  hub.startHeartbeat();
  return { server, hub };
}
