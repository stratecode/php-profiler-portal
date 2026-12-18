export function fmtNs(ns: number): string {
  if (!Number.isFinite(ns)) return "–";
  const a = Math.abs(ns);
  if (a >= 1e9) return (ns / 1e9).toFixed(2) + " s";
  if (a >= 1e6) return (ns / 1e6).toFixed(2) + " ms";
  if (a >= 1e3) return (ns / 1e3).toFixed(1) + " µs";
  return Math.round(ns) + " ns";
}

export const fmtInt = (n: number) => Math.round(n).toLocaleString("en-US");

export const fmtPct = (x: number) => (x * 100).toFixed(x > 0 && x < 0.001 ? 2 : 1) + "%";

export function fmtTime(ts: string | number): string {
  const d = typeof ts === "number" ? new Date(ts) : new Date(ts.includes("T") ? ts : ts.replace(" ", "T") + "Z");
  return d.toLocaleTimeString([], { hour12: false }) + "." + String(d.getMilliseconds()).padStart(3, "0");
}

export function fmtDateTime(ts: string | number): string {
  const d = typeof ts === "number" ? new Date(ts) : new Date(ts.includes("T") ? ts : ts.replace(" ", "T") + "Z");
  return d.toLocaleString([], { hour12: false });
}

/** Stable hue per function name, warm palette, for flame graph colours. */
export function hueFor(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return 8 + (h % 48);
}

export function statusClass(status: number | undefined): "ok" | "redirect" | "client" | "server" | "none" {
  if (!status) return "none";
  return status >= 500 ? "server" : status >= 400 ? "client" : status >= 300 ? "redirect" : "ok";
}

export function fmtBytes(b: number): string {
  if (!Number.isFinite(b) || b <= 0) return "–";
  if (b >= 1 << 30) return (b / (1 << 30)).toFixed(2) + " GiB";
  if (b >= 1 << 20) return (b / (1 << 20)).toFixed(1) + " MiB";
  if (b >= 1 << 10) return (b / (1 << 10)).toFixed(1) + " KiB";
  return Math.round(b) + " B";
}
