import { describe, it, expect } from "vitest";
import { extractReferences, primarySuspects } from "../src/forge/diagnose.js";

describe("extractReferences (self-repair diagnosis)", () => {
  it("parses tsc parenthesized locations", () => {
    const out = "packages/core/src/agents/CodingAgent.ts(42,7): error TS2322: Type 'string' is not assignable.";
    expect(extractReferences(out)).toEqual([{ path: "packages/core/src/agents/CodingAgent.ts", line: 42, isTest: false }]);
  });

  it("parses tsc pretty (colon) locations", () => {
    const out = "packages/core/src/memory/MemorySystem.ts:120:5 - error TS2554: Expected 1 arguments.";
    expect(extractReferences(out)).toEqual([{ path: "packages/core/src/memory/MemorySystem.ts", line: 120, isTest: false }]);
  });

  it("parses vitest FAIL lines and stack references", () => {
    const out = [
      "FAIL packages/core/test/foo.test.ts > does a thing",
      "AssertionError: expected 2 to be 3",
      "❯ packages/core/src/util/math.ts:8:11",
    ].join("\n");
    const refs = extractReferences(out);
    expect(refs).toContainEqual({ path: "packages/core/test/foo.test.ts", line: undefined, isTest: true });
    expect(refs).toContainEqual({ path: "packages/core/src/util/math.ts", line: 8, isTest: false });
  });

  it("normalizes backslashes and absolute paths to repo-relative", () => {
    const out = "at fn (C:\\Users\\me\\sable\\packages\\core\\src\\a.ts:15:3)";
    expect(extractReferences(out)).toEqual([{ path: "packages/core/src/a.ts", line: 15, isTest: false }]);
  });

  it("dedupes by path, keeping the first line and appearance order", () => {
    const out = [
      "packages/core/src/a.ts:1:1 - error",
      "packages/core/src/b.ts(2,2): error",
      "packages/core/src/a.ts:9:9 - error",
    ].join("\n");
    expect(extractReferences(out)).toEqual([
      { path: "packages/core/src/a.ts", line: 1, isTest: false },
      { path: "packages/core/src/b.ts", line: 2, isTest: false },
    ]);
  });

  it("returns nothing for clean output", () => {
    expect(extractReferences("All checks passed. 120 tests ok.")).toEqual([]);
  });

  it("classifies test vs source files", () => {
    const refs = extractReferences("FAIL packages/core/test/foo.test.ts\n❯ packages/core/src/foo.ts:3:1");
    const test = refs.find((r) => r.path.includes("foo.test.ts"));
    const src = refs.find((r) => r.path.endsWith("src/foo.ts"));
    expect(test?.isTest).toBe(true);
    expect(src?.isTest).toBe(false);
  });

  it("primarySuspects puts source files before test files", () => {
    const refs = extractReferences(
      ["FAIL packages/core/test/foo.test.ts", "❯ packages/core/src/foo.ts:3:1"].join("\n"),
    );
    const ranked = primarySuspects(refs);
    expect(ranked[0].path).toBe("packages/core/src/foo.ts"); // the likely bug leads
    expect(ranked[ranked.length - 1].isTest).toBe(true);
  });
});
