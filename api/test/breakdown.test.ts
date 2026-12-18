import { describe, expect, it } from "vitest";
import { categoryOf, categorySql, classGraph, classOf, summarize } from "../src/breakdown.js";

describe("categoryOf", () => {
  it.each([
    ["PDOStatement::execute", "db"],
    ["mysqli_query", "db"],
    ["Redis::get", "db"],
    ["curl_exec", "http"],
    ["SQL: SELECT * FROM t WHERE id = ?", "db"],
    ["SQL prepare: INSERT INTO t VALUES (?, ?)", "db"],
    ["GuzzleHttp\\Handler\\CurlHandler::__invoke", "http"],
    ["file_get_contents", "io"],
    ["fopen", "io"],
    ["compile: /var/www/a.php", "compile"],
    ["include(/var/www/a.php)", "compile"],
    ["Includes\\Foo::bar", "php"],
    ["usleep", "wait"],
    ["App\\Service\\Orders::load", "php"],
    ["json_encode", "php"],
    ["file_exists_not_really", "php"],
    ["{main}", "php"],
  ])("%s -> %s", (fn, cat) => expect(categoryOf(fn)).toBe(cat));
});

describe("categorySql", () => {
  it("is a multiIf over the same rules, quoting nothing user supplied", () => {
    const s = categorySql("leaf");
    expect(s).toMatch(/^multiIf\(/);
    expect(s).toContain("'db'");
    expect(s.endsWith(", 'php')")).toBe(true);
  });
});

describe("summarize", () => {
  it("shares add up and top functions exclude plain PHP", () => {
    const b = summarize([
      { cat: "db", leaf: "PDOStatement::execute", ns: 600 },
      { cat: "db", leaf: "PDO::prepare", ns: 100 },
      { cat: "http", leaf: "curl_exec", ns: 200 },
      { cat: "php", leaf: "Foo::bar", ns: 100 },
    ]);
    expect(b.total_ns).toBe(1000);
    expect(b.categories.find((c) => c.key === "db")!.share).toBeCloseTo(0.7);
    expect(b.categories.reduce((a, c) => a + c.share, 0)).toBeCloseTo(1);
    expect(b.top.db![0]).toEqual({ fn: "PDOStatement::execute", self_ns: 600 });
    expect(b.top.php).toBeUndefined();
  });
  it("empty input does not divide by zero", () => {
    expect(summarize([]).categories.every((c) => c.share === 0)).toBe(true);
  });
});

describe("classGraph", () => {
  it("classOf groups methods by class and plain functions together", () => {
    expect(classOf("App\\A::run")).toBe("App\\A");
    expect(classOf("json_encode")).toBe("(functions)");
    expect(classOf("curl_exec")).toBe("curl_exec");
    expect(classOf("SQL: SELECT a::int FROM t")).toBe("(SQL statements)");
    expect(classOf("compile: /x.php")).toBe("(includes)");
    expect(classOf("{main}")).toBe("{main}");
  });
  it("builds weighted edges between classes, skipping same-class calls", () => {
    const g = classGraph([
      { stack: "{main};C::a;C::b;Repo::find;PDOStatement::execute", ns: 700 },
      { stack: "{main};C::a;Gw::call;curl_exec", ns: 200 },
      { stack: "{main};C::a", ns: 100 },
    ]);
    expect(g.total_ns).toBe(1000);
    const e = (f: string, t: string) => g.edges.find((x) => x.from === f && x.to === t);
    expect(e("{main}", "C")!.ns).toBe(1000);
    expect(e("C", "Repo")!.ns).toBe(700);
    expect(e("Repo", "PDOStatement")!.ns).toBe(700);
    expect(g.edges.find((x) => x.from === "C" && x.to === "C")).toBeUndefined();
    const pdo = g.nodes.find((n) => n.name === "PDOStatement")!;
    expect(pdo.category).toBe("db");
    expect(g.nodes.find((n) => n.name === "Gw")!.incl_ns).toBe(200);
    expect(g.nodes.find((n) => n.name === "C")!.incl_ns).toBe(1000);
  });
  it("keeps only the heaviest nodes and reports how many were hidden", () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ stack: `{main};K${i}::run`, ns: 10 + i }));
    const g = classGraph(rows, 4);
    expect(g.nodes).toHaveLength(4);
    expect(g.hidden_nodes).toBe(7);
    expect(g.edges.every((e) => g.nodes.some((n) => n.name === e.to))).toBe(true);
  });
});
