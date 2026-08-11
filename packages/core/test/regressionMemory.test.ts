import { describe, it, expect } from "vitest";
import { RegressionMemory, regressionSignature } from "../src/forge/RegressionMemory.js";

describe("regressionSignature", () => {
  it("is stable regardless of file order and slashes", () => {
    const a = regressionSignature("test", ["b/y.ts", "a\\x.ts"]);
    const b = regressionSignature("test", ["a/x.ts", "b/y.ts"]);
    expect(a).toBe(b);
    expect(a).toBe("test::a/x.ts,b/y.ts");
  });
});

describe("RegressionMemory", () => {
  it("records fixes and detects recurrence", () => {
    const m = new RegressionMemory();
    const sig = regressionSignature("test", ["src/a.ts"]);
    const first = m.record(sig, "fixed off-by-one", 1000);
    expect(first.count).toBe(1);
    expect(m.isRecurring(sig)).toBe(false);
    const second = m.record(sig, "fixed again", 2000, "forge/x");
    expect(second.count).toBe(2);
    expect(second.firstAt).toBe(1000);
    expect(second.lastAt).toBe(2000);
    expect(m.isRecurring(sig)).toBe(true);
    expect(m.seen(sig)?.ref).toBe("forge/x");
  });

  it("lists most-recent first and round-trips a snapshot", () => {
    const m = new RegressionMemory();
    m.record("test::a", "a", 1000);
    m.record("test::b", "b", 3000);
    expect(m.list().map((r) => r.signature)).toEqual(["test::b", "test::a"]);
    const restored = new RegressionMemory(m.snapshot());
    expect(restored.seen("test::b")?.summary).toBe("b");
  });
});
