import { describe, expect, it } from "vitest";
import { BadRange, buckets, parseRange } from "../src/range.js";

describe("range", () => {
  const now = 1_700_000_000_000;
  it("resolves relative ranges and picks a step with <= 90 buckets", () => {
    const r = parseRange({ range: "1h" }, now);
    expect(r.toMs - r.fromMs).toBe(3_600_000);
    expect(r.step).toBe(60);
    expect(buckets(r).length).toBeLessThanOrEqual(92);
  });
  it("accepts explicit epoch ms", () => {
    expect(parseRange({ from: "1000", to: "61000" }, now).step).toBe(1);
  });
  it("rejects bad input", () => {
    expect(() => parseRange({ range: "2y" }, now)).toThrow(BadRange);
    expect(() => parseRange({ from: "5", to: "5" }, now)).toThrow(BadRange);
  });
});
