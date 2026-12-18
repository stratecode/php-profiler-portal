import { reactive } from "vue";
import { get } from "./api";

/** Declaration site reported by the extension (`symbols` messages). */
export interface Symbol { file: string; line: number }

const table = reactive(new Map<string, Symbol>());
let loadedFor: string | null = null;

/** Loads where functions are declared; cheap to call repeatedly, reloads when the app filter changes. */
export async function loadSymbols(app: string, force = false): Promise<void> {
  if (!force && loadedFor === app) return;
  loadedFor = app;
  try {
    const r = await get<{ symbols: [string, string, number][] }>("/symbols", { app }, false);
    table.clear();
    for (const [n, file, line] of r.symbols) table.set(n, { file, line });
  } catch {
    loadedFor = null; // retry next time; frames still render without locations
  }
}

export const symbolOf = (name: string): Symbol | undefined => table.get(name);

export type FrameKind = "php" | "include" | "sql";
export interface ParsedFrame {
  kind: FrameKind;
  /** Namespace with trailing backslash ("App\\Repo\\"), or "". */
  ns: string;
  /** `Class` for methods, "" for plain functions. */
  cls: string;
  /** Method or function name; for include frames the path, for SQL the statement. */
  member: string;
  /** SQL frames: prepare or execute. */
  detail?: string;
}

/** Splits a frame name from the extension: `Ns\Class::method`, `Ns\func`, `compile: /file.php`, `SQL: ...`. */
export function parseFrame(name: string): ParsedFrame {
  const inc = /^compile: (.*)$/s.exec(name);
  if (inc) return { kind: "include", ns: "", cls: "", member: inc[1]! };
  const sql = /^SQL( prepare)?: (.*)$/s.exec(name);
  if (sql) return { kind: "sql", ns: "", cls: "", member: sql[2]!, detail: sql[1] ? "prepare" : "execute" };
  const sep = name.indexOf("::");
  const head = sep >= 0 ? name.slice(0, sep) : "";
  const member = sep >= 0 ? name.slice(sep + 2) : name;
  const full = sep >= 0 ? head : member;
  const cut = full.lastIndexOf("\\");
  const ns = cut >= 0 ? full.slice(0, cut + 1) : "";
  const base = cut >= 0 ? full.slice(cut + 1) : full;
  return sep >= 0 ? { kind: "php", ns, cls: base, member } : { kind: "php", ns, cls: "", member: base };
}

/** `/var/www/src/CORE/Models/User.php` → dir `…/CORE/Models/`, base `User.php` (the directory is trimmed to 2 levels). */
export function splitPath(path: string): { dir: string; base: string } {
  const i = path.lastIndexOf("/");
  if (i < 0) return { dir: "", base: path };
  const parts = path.slice(0, i).split("/").filter(Boolean);
  const dir = parts.length > 2 ? "…/" + parts.slice(-2).join("/") + "/" : "/" + parts.join("/") + (parts.length ? "/" : "");
  return { dir, base: path.slice(i + 1) };
}
