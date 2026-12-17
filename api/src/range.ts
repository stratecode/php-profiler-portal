const RANGES: Record<string, number> = {
  "5m": 5 * 60,
  "15m": 15 * 60,
  "1h": 3600,
  "6h": 6 * 3600,
  "24h": 24 * 3600,
  "7d": 7 * 86400,
  "30d": 30 * 86400,
};

const STEPS = [1, 5, 10, 15, 30, 60, 300, 600, 900, 1800, 3600, 7200, 21600, 43200, 86400];

export interface TimeRange {
  fromMs: number;
  toMs: number;
  /** Bucket width in seconds for time series. */
  step: number;
}

export class BadRange extends Error {}

/** `range=1h` (relative to now) or explicit `from`/`to` in epoch milliseconds. */
export function parseRange(q: { range?: string; from?: string; to?: string }, now = Date.now()): TimeRange {
  let fromMs: number;
  let toMs: number;
  if (q.from !== undefined || q.to !== undefined) {
    toMs = q.to !== undefined ? Number(q.to) : now;
    fromMs = q.from !== undefined ? Number(q.from) : toMs - RANGES["1h"]! * 1000;
    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs >= toMs) {
      throw new BadRange("from/to must be epoch milliseconds with from < to");
    }
  } else {
    const secs = RANGES[q.range ?? "1h"];
    if (secs === undefined) throw new BadRange(`range must be one of ${Object.keys(RANGES).join(", ")}`);
    toMs = now;
    fromMs = now - secs * 1000;
  }
  const span = (toMs - fromMs) / 1000;
  const step = STEPS.find((s) => span / s <= 90) ?? STEPS[STEPS.length - 1]!;
  return { fromMs, toMs, step };
}

/** ClickHouse DateTime64(3) query-parameter literal. */
export function chTime(ms: number): string {
  return (ms / 1000).toFixed(3);
}

/** Aligned bucket starts (epoch seconds) covering the range. */
export function buckets(r: TimeRange): number[] {
  const out: number[] = [];
  const first = Math.floor(r.fromMs / 1000 / r.step) * r.step;
  for (let t = first; t * 1000 <= r.toMs; t += r.step) out.push(t);
  return out;
}
