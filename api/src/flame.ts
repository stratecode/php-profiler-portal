export type FoldedRow = { stack: string; ns: number };

export interface FlameNode {
  name: string;
  /** Inclusive time (ns). */
  value: number;
  /** Exclusive time (ns). */
  self: number;
  children: FlameNode[];
}

const SEP = ";";

/** Builds a call tree from folded stacks and prunes nodes below `minFraction` of the total. */
export function buildFlame(rows: FoldedRow[], minFraction = 0.0005): FlameNode {
  const root: FlameNode = { name: "all", value: 0, self: 0, children: [] };
  const index = new Map<FlameNode, Map<string, FlameNode>>();
  for (const { stack, ns } of rows) {
    if (ns <= 0) continue;
    root.value += ns;
    let cur = root;
    for (const name of stack.split(SEP)) {
      let kids = index.get(cur);
      if (!kids) index.set(cur, (kids = new Map()));
      let next = kids.get(name);
      if (!next) {
        next = { name, value: 0, self: 0, children: [] };
        kids.set(name, next);
        cur.children.push(next);
      }
      next.value += ns;
      cur = next;
    }
    cur.self += ns;
  }
  const floor = root.value * minFraction;
  const prune = (n: FlameNode): void => {
    n.children = n.children.filter((c) => c.value >= floor);
    n.children.sort((a, b) => b.value - a.value);
    n.children.forEach(prune);
  };
  prune(root);
  return root;
}

export interface FunctionStat {
  name: string;
  self_ns: number;
  incl_ns: number;
}

/** Self and inclusive time per function (a function is counted once per stack, so recursion is not double counted). */
export function functionStats(rows: FoldedRow[]): FunctionStat[] {
  const m = new Map<string, FunctionStat>();
  for (const { stack, ns } of rows) {
    const frames = stack.split(SEP);
    const leaf = frames[frames.length - 1]!;
    for (const f of new Set(frames)) {
      let s = m.get(f);
      if (!s) m.set(f, (s = { name: f, self_ns: 0, incl_ns: 0 }));
      s.incl_ns += ns;
      if (f === leaf) s.self_ns += ns;
    }
  }
  return [...m.values()].sort((a, b) => b.self_ns - a.self_ns);
}

export interface FunctionDetail {
  name: string;
  self_ns: number;
  incl_ns: number;
  callers: { name: string; ns: number }[];
  callees: { name: string; ns: number }[];
}

/** Who calls `fn` and where its time goes, from the stacks that contain it. */
export function functionDetail(rows: FoldedRow[], fn: string, limit = 25): FunctionDetail {
  const callers = new Map<string, number>();
  const callees = new Map<string, number>();
  let self = 0;
  let incl = 0;
  for (const { stack, ns } of rows) {
    const frames = stack.split(SEP);
    const i = frames.indexOf(fn);
    if (i < 0) continue;
    incl += ns;
    const parent = i > 0 ? frames[i - 1]! : "(root)";
    callers.set(parent, (callers.get(parent) ?? 0) + ns);
    if (frames[frames.length - 1] === fn) {
      self += ns;
    } else {
      const child = frames[i + 1]!;
      callees.set(child, (callees.get(child) ?? 0) + ns);
    }
  }
  const top = (m: Map<string, number>) =>
    [...m.entries()]
      .map(([name, ns]) => ({ name, ns }))
      .sort((a, b) => b.ns - a.ns)
      .slice(0, limit);
  return { name: fn, self_ns: self, incl_ns: incl, callers: top(callers), callees: top(callees) };
}
