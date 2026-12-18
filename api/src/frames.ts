/** Frame names that the extension synthesises (not PHP functions). */

export interface SqlFrame {
  /** `prepare` frames come from PDO::prepare, the others from running a statement. */
  prepare: boolean;
  /** The statement text carried by the frame. It is cut by the extension, so it is a prefix. */
  prefix: string;
  /** True when the extension cut the statement (the label ends with an ellipsis). */
  cut: boolean;
}

/**
 * `SQL: SELECT ...` / `SQL prepare: INSERT ...` frames carry the statement, shortened to ~160 bytes
 * with a trailing `…`. Returns the prefix that identifies the full statements, or null for any other frame.
 */
export function parseSqlFrame(name: string): SqlFrame | null {
  const m = /^SQL( prepare)?: ([\s\S]*)$/.exec(name);
  if (!m) return null;
  const text = m[2]!;
  const cut = text.endsWith("…");
  return { prepare: !!m[1], prefix: cut ? text.slice(0, -1) : text, cut };
}
