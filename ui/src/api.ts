import { reactive, watch } from "vue";

export interface FlameNode { name: string; value: number; self: number; children: FlameNode[] }
export interface RequestRow {
  ts: string; app: string; host: string; pid: number; req: number; rid: string;
  wall_ns: number; datagrams: number; datagrams_received?: number; stacks?: number;
}
export interface FnRow { name: string; self_ns: number; incl_ns: number; requests?: number }
export interface Overview {
  from: number; to: number; step: number;
  kpi: {
    requests: number; p50_ns: number; p95_ns: number; p99_ns: number; avg_ns: number; max_ns: number;
    datagrams_expected: number; datagrams_received: number; datagrams_lost: number; stacks: number;
  };
  series: { t: number; requests: number; p50_ns: number; p95_ns: number; p99_ns: number }[];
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
