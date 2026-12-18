import type { ClassGraphData, ClassNode } from "./api";

export const NODE_W = 176;
export const NODE_H = 38;
const COL_GAP = 64;
const ROW_GAP = 14;

export interface Placed extends ClassNode { x: number; y: number; layer: number }
export interface Layout { nodes: Placed[]; width: number; height: number; layers: number }

/** Left-to-right layers by call depth (BFS distance from the entry classes; cycles cannot loop). */
export function layout(g: ClassGraphData): Layout {
  const names = new Set(g.nodes.map((n) => n.name));
  const edges = g.edges.filter((e) => names.has(e.from) && names.has(e.to));
  const incoming = new Set(edges.map((e) => e.to));
  let roots = g.nodes.filter((n) => !incoming.has(n.name)).map((n) => n.name);
  if (!roots.length && g.nodes[0]) roots = [g.nodes[0].name];
  const layer = new Map<string, number>(roots.map((r) => [r, 0]));
  const queue = [...roots];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const e of edges) {
      if (e.from === cur && !layer.has(e.to)) {
        layer.set(e.to, layer.get(cur)! + 1);
        queue.push(e.to);
      }
    }
  }
  const cols = new Map<number, ClassNode[]>();
  for (const n of g.nodes) {
    const l = layer.get(n.name) ?? 0;
    cols.set(l, [...(cols.get(l) ?? []), n]);
  }
  const placed: Placed[] = [];
  let maxRows = 0;
  for (const [l, list] of cols) {
    list.sort((a, b) => b.incl_ns - a.incl_ns);
    maxRows = Math.max(maxRows, list.length);
    list.forEach((n, i) => placed.push({ ...n, layer: l, x: l * (NODE_W + COL_GAP), y: i * (NODE_H + ROW_GAP) }));
  }
  const layers = cols.size ? Math.max(...cols.keys()) + 1 : 0;
  return { nodes: placed, layers, width: Math.max(1, layers) * (NODE_W + COL_GAP) - COL_GAP, height: Math.max(1, maxRows) * (NODE_H + ROW_GAP) - ROW_GAP };
}

/** `App\Http\OrderController` -> `…Http\OrderController` when it does not fit. */
export function shortName(name: string, max = 20): string {
  if (name.length <= max) return name;
  const parts = name.split("\\");
  let out = parts[parts.length - 1]!;
  for (let i = parts.length - 2; i >= 0 && out.length + parts[i]!.length + 1 <= max - 1; i--) out = `${parts[i]}\\${out}`;
  return out.length < name.length ? `…${out.startsWith("\\") ? "" : "\\"}${out}` : out;
}
