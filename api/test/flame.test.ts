import { describe, expect, it } from "vitest";
import { buildFlame, functionDetail, functionStats } from "../src/flame.js";

// Same fixture as the extension's folded-stack unit test: {main}=40, a=30, a;b=20, main;b=10.
const rows = [
  { stack: "{main}", ns: 40 },
  { stack: "{main};a", ns: 30 },
  { stack: "{main};a;b", ns: 20 },
  { stack: "{main};b", ns: 10 },
];

describe("flame", () => {
  it("builds an exact tree", () => {
    const t = buildFlame(rows, 0);
    expect(t.value).toBe(100);
    const main = t.children[0]!;
    expect(main).toMatchObject({ name: "{main}", value: 100, self: 40 });
    expect(main.children.map((c) => [c.name, c.value, c.self])).toEqual([
      ["a", 50, 30],
      ["b", 10, 10],
    ]);
  });
  it("prunes tiny nodes", () => {
    const t = buildFlame([...rows, { stack: "{main};tiny", ns: 1 }], 0.05);
    expect(JSON.stringify(t)).not.toContain("tiny");
  });
  it("computes self/inclusive per function without double counting recursion", () => {
    const s = Object.fromEntries(functionStats([...rows, { stack: "r;r;r", ns: 7 }]).map((f) => [f.name, f]));
    expect(s["b"]).toMatchObject({ self_ns: 30, incl_ns: 30 });
    expect(s["a"]).toMatchObject({ self_ns: 30, incl_ns: 50 });
    expect(s["r"]).toMatchObject({ self_ns: 7, incl_ns: 7 });
  });
  it("lists callers and callees", () => {
    const d = functionDetail(rows, "b");
    expect(d.callers).toEqual([
      { name: "a", ns: 20 },
      { name: "{main}", ns: 10 },
    ]);
    const m = functionDetail(rows, "{main}");
    expect(m.self_ns).toBe(40);
    expect(m.callees.map((c) => c.name)).toEqual(["a", "b"]);
  });
});
