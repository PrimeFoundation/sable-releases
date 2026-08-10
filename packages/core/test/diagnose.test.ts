import { describe, it, expect } from "vitest";
import { extractReferences } from "../src/forge/diagnose.js";

describe("extractReferences (self-repair diagnosis)", () => {
  it("parses tsc parenthesized locations", () => {
    const out = "packages/core/src/agents/CodingAgent.ts(42,7): error TS2322: Type 'string' is not assignable.";
    expect(extractReferences(out)).toEqual([{ path: "packages/core/src/agents/CodingAgent.ts", line: 42 }]);
  });

  it("parses tsc pretty (colon) locations", () => {
    const out = "packages/core/src/memory/MemorySystem.ts:120:5 - error TS2554: Expected 1 arguments.";
    expect(extractReferences(out)).toEqual([{ path: "packages/core/src/memory/MemorySystem.ts", line: 120 }]);
  });

  it("parses vitest FAIL lines and stack references", () => {
    const out = [
      "FAIL packages/core/test/foo.test.ts > does a thing",
      "AssertionError: expected 2 to be 3",
      "❯ packages/core/src/util/math.ts:8:11",
    ].join("\n");
    const refs = extractReferences(out);
    expect(refs).toContainEqual({ path: "packages/core/test/foo.test.ts", line: undefined });
    expect(refs).toContainEqual({ path: "packages/core/src/util/math.ts", line: 8 });
  });

  it("normalizes backslashes and absolute paths to repo-relative", () => {
    const out = "at fn (C:\\Users\\me\\sable\\packages\\core\\src\\a.ts:15:3)";
    expect(extractReferences(out)).toEqual([{ path: "packages/core/src/a.ts", line: 15 }]);
  });

  it("dedupes by path, keeping the first line and appearance order", () => {
    const out = [
      "packages/core/src/a.ts:1:1 - error",
      "packages/core/src/b.ts(2,2): error",
      "packages/core/src/a.ts:9:9 - error",
    ].join("\n");
    expect(extractReferences(out)).toEqual([
      { path: "packages/core/src/a.ts", line: 1 },
      { path: "packages/core/src/b.ts", line: 2 },
    ]);
  });

  it("returns nothing for clean output", () => {
    expect(extractReferences("All checks passed. 120 tests ok.")).toEqual([]);
  });
});
