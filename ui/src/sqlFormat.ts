/**
 * Lays a normalised SQL statement out over several lines for reading. Display only: it never changes
 * the tokens, so copying the result runs the same statement. Strings and quoted identifiers are kept intact.
 */
const BREAK_BEFORE = [
  "UNION ALL", "UNION", "SELECT", "FROM", "WHERE", "GROUP BY", "HAVING", "ORDER BY", "LIMIT", "OFFSET",
  "INSERT INTO", "VALUES", "UPDATE", "SET", "DELETE FROM", "LEFT OUTER JOIN", "RIGHT OUTER JOIN", "LEFT JOIN", "RIGHT JOIN",
  "INNER JOIN", "CROSS JOIN", "JOIN", "ON DUPLICATE KEY UPDATE",
];
const INDENT_BEFORE = ["AND", "OR", "ON"];

function tokens(sql: string): string[] {
  const out: string[] = [];
  const re = /'(?:[^'\\]|\\.|'')*'|"(?:[^"\\]|\\.)*"|`[^`]*`|\s+|[(),]|[^\s(),'"`]+/gy;
  let m: RegExpExecArray | null;
  while ((m = re.exec(sql))) out.push(m[0]);
  return out;
}

export function formatSql(sql: string): string {
  const toks = tokens(sql.trim());
  // Index of the non-space tokens, so multi-word keywords can look ahead.
  const idx = toks.map((t, i) => (/^\s+$/.test(t) ? -1 : i)).filter((i) => i >= 0);
  const upper = (k: number, n: number) => idx.slice(k, k + n).map((i) => toks[i]!).join(" ").toUpperCase();
  let out = "";
  let depth = 0;
  let space = false; // whitespace seen before the next token in the source
  const nl = (indent: number) => "\n" + "  ".repeat(Math.max(0, indent));
  let k = 0;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]!;
    if (/^\s+$/.test(t)) { space = true; continue; }
    const kw = BREAK_BEFORE.find((c) => upper(k, c.split(" ").length) === c && !(c === "SET" && depth > 0));
    if (kw) {
      const n = kw.split(" ").length;
      const text = idx.slice(k, k + n).map((j) => toks[j]!).join(" ");
      out += (out ? nl(depth) : "") + text;
      i = idx[k + n - 1]!;
      k += n;
      space = false;
      continue;
    }
    k++;
    if (depth === 0 && INDENT_BEFORE.includes(t.toUpperCase()) && !/\b(CASE|BETWEEN)\b[^\n]*$/i.test(out) ) {
      out += nl(1) + t;
      space = false;
      continue;
    }
    if (t === "(") depth++;
    if (t === ")") depth = Math.max(0, depth - 1);
    out += (space && out && !out.endsWith("\n") && !out.endsWith("  ") ? " " : "") + t;
    space = false;
  }
  return out;
}
