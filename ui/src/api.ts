import { reactive, watch } from "vue";

export interface FlameNode { name: string; value: number; self: number; children: FlameNode[] }
export interface RequestRow {
  ts: string; app: string; host: string; pid: number; req: number; rid: string;
  wall_ns: number; datagrams: number; datagrams_received?: number; stacks?: number;
  http_method?: string; http_path?: string; http_route_key?: string; http_status?: number;
  mem_peak_real_bytes?: number; mem_limit_bytes?: number; error_type?: string; error_oom?: number;
  sql_calls?: number; sql_time_ns?: number; io_calls?: number; io_time_ns?: number;
}
export interface HttpMeta extends RequestRow {
  http_route: string; http_bytes: number; http_host: string; http_query: string;
  http_query_keys: string[]; http_headers: Record<string, string>;
  mem_peak_real_bytes: number; mem_limit_bytes: number; mem_peak_bytes: number; mem_usage_bytes: number; mem_rss_bytes: number;
  error_message: string; error_file: string; error_line: number;
  timeline_calls?: number; timeline_messages?: number; timeline_truncated?: number;
  sql_messages: number; io_errors: number; io_bytes_read: number; io_bytes_written: number; io_messages: number;
}
export interface RouteRow {
  method: string; route: string; requests: number; p50_ns: number; p95_ns: number; p99_ns: number; total_ns: number;
  errors_5xx: number; errors_4xx: number; error_rate: number; avg_bytes: number; last_seen: string; from_template: boolean;
  mem_p95_bytes: number; mem_max_bytes: number; ooms: number; sql_avg_calls: number; sql_max_calls: number;
}
export interface FnRow { name: string; self_ns: number; incl_ns: number; requests?: number }
export interface Overview {
  from: number; to: number; step: number;
  kpi: {
    requests: number; p50_ns: number; p95_ns: number; p99_ns: number; avg_ns: number; max_ns: number;
    datagrams_expected: number; datagrams_received: number; datagrams_lost: number; stacks: number;
    http_requests: number; errors_5xx: number; errors_4xx: number;
    mem_p95_bytes: number; mem_max_bytes: number; mem_requests: number; mem_max_ratio: number; fatals: number; ooms: number;
    sql_calls: number; sql_time_ns: number; sql_requests: number; n1_requests: number;
    io_calls: number; io_errors: number; io_time_ns: number; io_requests: number;
  };
  series: { t: number; requests: number; p50_ns: number; p95_ns: number; p99_ns: number; errors: number; mem_p95_bytes: number; ooms: number }[];
}

export const RANGES = ["5m", "15m", "1h", "6h", "24h", "7d", "30d"] as const;

const saved = (() => {
  try { return JSON.parse(localStorage.getItem("portal.filters") ?? "{}"); } catch { return {}; }
})();

/** Global filters shared by every view; `tick` bumps when live data arrives. */
export const filters = reactive({
  app: (saved.app as string) ?? "",
  range: (saved.range as string) ?? "1h",
  tick: 0,
});
watch(() => [filters.app, filters.range], () =>
  localStorage.setItem("portal.filters", JSON.stringify({ app: filters.app, range: filters.range })));

export async function get<T>(path: string, params: Record<string, string | number | undefined> = {}, scoped = true): Promise<T> {
  const q = new URLSearchParams();
  if (scoped) {
    q.set("range", filters.range);
    if (filters.app) q.set("app", filters.app);
  }
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") q.set(k, String(v));
  const r = await fetch(`/api${path}?${q}`);
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`);
  return (await r.json()) as T;
}

export interface Breakdown {
  total_ns: number;
  categories: { key: string; label: string; self_ns: number; share: number }[];
  top: Record<string, { fn: string; self_ns: number }[]>;
}
export interface RouteBreakdown extends Breakdown { method: string; route: string }
export interface ClassNode { name: string; self_ns: number; incl_ns: number; category: string; cats: Record<string, number> }
export interface ClassEdge { from: string; to: string; ns: number; calls: number }
export interface ClassGraphData { total_ns: number; nodes: ClassNode[]; edges: ClassEdge[]; hidden_nodes: number }

export interface SqlQuery {
  sql: string; kind: string; calls: number; total_ns: number; max_ns: number; avg_ns: number; errors: number;
  requests: number; repeated_requests: number; max_calls_per_request: number; last_seen: string;
}
export interface SqlCaller { function: string; line: number; count: number }
/** A query inside one request (`callers` is the JSON the extension sent). */
export interface RequestQuery { kind: string; sql: string; calls: number; errors: number; total_ns: number; max_ns: number; rows: number; repeated: number; callers: string }
export interface IoTarget {
  target: string; kind: "file" | "http"; calls: number; errors: number; time_ns: number; avg_ns: number; worst_ns: number;
  bytes_read: number; bytes_written: number; requests: number; last_seen: string;
}
export interface IoFunction { function: string; calls: number; errors: number; time_ns: number; bytes_read: number; bytes_written: number; requests: number }
export interface RequestIo { entry: "function" | "path"; kind: string; fn: string; path: string; calls: number; errors: number; time_ns: number; bytes_read: number; bytes_written: number }
