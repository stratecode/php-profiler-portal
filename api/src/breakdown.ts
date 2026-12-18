// "Where does the time go": classify each call path by the function that owns
// its self time (the leaf), and build the class-to-class call graph.
//
// The leaf is what matters: an internal function such as curl_exec or
// PDOStatement::execute spends its self time waiting on the outside world,
// while user code in the same stack is plain PHP.  Rules are lowercase regexes
// (RE2 and JavaScript agree on this subset) and are matched against the
// lowercased leaf name.  `.` stands for the `\` of namespaces.

export interface Category {
  key: string;
  label: string;
  re: string;
}

// Order matters: the first match wins; anything else is PHP code.
export const CATEGORIES: Category[] = [
  {
    key: "db",
    label: "Database & cache",
    re: "^(sql( prepare)?: |pdo::|pdostatement::|mysqli::|mysqli_|mysqli_stmt::|pg_|oci_|sqlsrv_|sqlite3::|sqlite3stmt::|redis::|memcached::|memcache::|mongodb.)",
  },
  {
    key: "http",
    label: "External HTTP & sockets",
    re: "^(curl_|curlhandle::|curlmultihandle::|guzzlehttp.|symfony.component.httpclient.|fsockopen$|pfsockopen$|stream_socket_|stream_select$|socket_|http.client.)",
  },
  {
    key: "io",
    label: "File I/O",
    re: "^(file_get_contents$|file_put_contents$|fopen$|fread$|fwrite$|fgets$|fgetc$|fgetcsv$|fputcsv$|fputs$|fclose$|fflush$|fpassthru$|file$|readfile$|unlink$|rename$|copy$|mkdir$|rmdir$|scandir$|glob$|opendir$|readdir$|touch$|chmod$|stat$|lstat$|is_file$|is_dir$|is_readable$|is_writable$|file_exists$|filesize$|filemtime$|realpath$|tempnam$|tmpfile$|splfileobject::|spltempfileobject::|directoryiterator::|filesystemiterator::|recursivedirectoryiterator::)",
  },
  { key: "compile", label: "Include & compile", re: "^(compile: |(include|require)(_once)?[(])" },
  { key: "wait", label: "Sleep", re: "^(sleep|usleep|time_nanosleep|time_sleep_until)$" },
];
export const PHP: Category = { key: "php", label: "PHP code", re: "" };
export const ALL_CATEGORIES: Category[] = [...CATEGORIES, PHP];

const compiled = CATEGORIES.map((c) => ({ key: c.key, re: new RegExp(c.re) }));

export function categoryOf(leaf: string): string {
  const l = leaf.toLowerCase();
  for (const c of compiled) if (c.re.test(l)) return c.key;
  return PHP.key;
}

/** SQL expression with the same classification, for a column holding the leaf name. */
export function categorySql(col: string): string {
  const arms = CATEGORIES.map((c) => `match(lower(${col}), '${c.re.replace(/'/g, "\\'")}'), '${c.key}'`);
  return `multiIf(${arms.join(", ")}, '${PHP.key}')`;
}

export interface CategoryRow {
  cat: string;
  leaf: string;
  ns: number;
}

export interface BreakdownTop {
  fn: string;
  self_ns: number;
}

export interface Breakdown {
  total_ns: number;
  categories: { key: string; label: string; self_ns: number; share: number }[];
  /** Heaviest leaf functions of every category that is not plain PHP code. */
  top: Record<string, BreakdownTop[]>;
}

export function summarize(rows: CategoryRow[], topN = 5): Breakdown {
  const total = rows.reduce((a, r) => a + Number(r.ns), 0);
  const by = new Map<string, number>();
  const fns = new Map<string, Map<string, number>>();
  for (const r of rows) {
    by.set(r.cat, (by.get(r.cat) ?? 0) + Number(r.ns));
    if (r.cat === PHP.key) continue;
    const m = fns.get(r.cat) ?? new Map<string, number>();
    m.set(r.leaf, (m.get(r.leaf) ?? 0) + Number(r.ns));
    fns.set(r.cat, m);
  }
  const top: Record<string, BreakdownTop[]> = {};
  for (const [cat, m] of fns) {
    top[cat] = [...m].sort((a, b) => b[1] - a[1]).slice(0, topN).map(([fn, self_ns]) => ({ fn, self_ns }));
  }
  return {
    total_ns: total,
    categories: ALL_CATEGORIES.map((c) => {
      const ns = by.get(c.key) ?? 0;
      return { key: c.key, label: c.label, self_ns: ns, share: total > 0 ? ns / total : 0 };
    }),
    top,
  };
}

// --- class graph -----------------------------------------------------------

/** `App\Repo\OrderRepo::find` -> `App\Repo\OrderRepo`; plain functions are grouped. */
export function classOf(frame: string): string {
  if (frame === "{main}") return "{main}";
  if (/^(compile: |(include|require)(_once)?\()/i.test(frame)) return "(includes)";
  if (/^sql( prepare)?: /i.test(frame)) return "(SQL statements)"; // the extension names statements `SQL: SELECT …`
  const i = frame.indexOf("::");
  if (i > 0) return frame.slice(0, i);
  // Built-ins that wait on the outside world (curl_exec, fopen, usleep…) stay visible as their own node.
  if (categoryOf(frame) !== PHP.key) return frame;
  return "(functions)";
}

export interface ClassNode {
  name: string;
  self_ns: number;
  /** time spent in this class or below it (each stack counted once per class) */
  incl_ns: number;
  /** dominant category of its self time */
  category: string;
  cats: Record<string, number>;
}
export interface ClassEdge {
  from: string;
  to: string;
  ns: number;
  calls: number;
}
export interface ClassGraph {
  total_ns: number;
  nodes: ClassNode[];
  edges: ClassEdge[];
  hidden_nodes: number;
}

export function classGraph(rows: { stack: string; ns: number }[], maxNodes = 30): ClassGraph {
  const nodes = new Map<string, ClassNode>();
  const edges = new Map<string, ClassEdge>();
  let total = 0;
  for (const { stack, ns: rawNs } of rows) {
    const ns = Number(rawNs);
    total += ns;
    const frames = stack.split(";");
    const classes = frames.map(classOf);
    const leaf = frames[frames.length - 1]!;
    const cat = categoryOf(leaf);
    const seen = new Set<string>();
    classes.forEach((c, i) => {
      let n = nodes.get(c);
      if (!n) nodes.set(c, (n = { name: c, self_ns: 0, incl_ns: 0, category: PHP.key, cats: {} }));
      if (!seen.has(c)) {
        seen.add(c);
        n.incl_ns += ns;
      }
      if (i === classes.length - 1) {
        n.self_ns += ns;
        n.cats[cat] = (n.cats[cat] ?? 0) + ns;
      }
      const prev = classes[i - 1];
      if (i > 0 && prev !== undefined && prev !== c) {
        const k = `${prev}\u0000${c}`;
        const e = edges.get(k) ?? { from: prev, to: c, ns: 0, calls: 0 };
        e.ns += ns;
        e.calls += 1;
        edges.set(k, e);
      }
    });
  }
  for (const n of nodes.values()) {
    n.category = Object.entries(n.cats).sort((a, b) => b[1] - a[1])[0]?.[0] ?? PHP.key;
  }
  const all = [...nodes.values()].sort((a, b) => b.incl_ns - a.incl_ns);
  const keep = new Set(all.slice(0, maxNodes).map((n) => n.name));
  return {
    total_ns: total,
    nodes: all.filter((n) => keep.has(n.name)),
    edges: [...edges.values()].filter((e) => keep.has(e.from) && keep.has(e.to)).sort((a, b) => b.ns - a.ns),
    hidden_nodes: Math.max(0, all.length - keep.size),
  };
}
