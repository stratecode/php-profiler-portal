import type { ClassEdge, ClassGraphData, ClassNode } from "./api";

/** Most neighbours drawn on each side of the focused class; the rest are summed in a "+N more" row. */
export const MAX_SIDE = 12;

export interface Neighbour { node: ClassNode; edge: ClassEdge }
export interface Focus {
  center: ClassNode;
  callers: Neighbour[];
  callees: Neighbour[];
  moreCallers: { count: number; ns: number };
  moreCallees: { count: number; ns: number };
}

/** The class to open first: the heaviest one nobody calls (the entry point), else the heaviest overall. */
export function defaultCenter(g: ClassGraphData): string {
  const called = new Set(g.edges.map((e) => e.to));
  const roots = g.nodes.filter((n) => !called.has(n.name));
  return (roots.length ? roots : g.nodes).slice().sort((a, b) => b.incl_ns - a.incl_ns)[0]?.name ?? "";
}

/** One class with who calls it and what it calls, strongest edges first. */
export function focusOn(g: ClassGraphData, name: string, max = MAX_SIDE): Focus | null {
  const byName = new Map(g.nodes.map((n) => [n.name, n]));
  const center = byName.get(name);
  if (!center) return null;
  const side = (edges: ClassEdge[], pick: (e: ClassEdge) => string) => {
    const all: Neighbour[] = edges
      .map((edge) => ({ node: byName.get(pick(edge))!, edge }))
      .filter((n) => n.node)
      .sort((a, b) => b.edge.ns - a.edge.ns);
    const rest = all.slice(max);
    return { shown: all.slice(0, max), more: { count: rest.length, ns: rest.reduce((t, n) => t + n.edge.ns, 0) } };
  };
  const ins = side(g.edges.filter((e) => e.to === name), (e) => e.from);
  const outs = side(g.edges.filter((e) => e.from === name), (e) => e.to);
  return { center, callers: ins.shown, callees: outs.shown, moreCallers: ins.more, moreCallees: outs.more };
}

/** `App\Http\OrderController` -> namespace `App\Http\` and base `OrderController`. */
export function splitClass(name: string): { ns: string; base: string } {
  const i = name.lastIndexOf("\\");
  return i < 0 ? { ns: "", base: name } : { ns: name.slice(0, i + 1), base: name.slice(i + 1) };
}

/** Shortens the namespace from the left until the name fits `max` characters. */
export function shortName(name: string, max = 20): string {
  if (name.length <= max) return name;
  const parts = name.split("\\");
  let out = parts[parts.length - 1]!;
  for (let i = parts.length - 2; i >= 0 && out.length + parts[i]!.length + 1 <= max - 1; i--) out = `${parts[i]}\\${out}`;
  return out.length < name.length ? `…${out.startsWith("\\") ? "" : "\\"}${out}` : out;
}
