import { describe, it, expect } from "vitest";
import { sumTo } from "../src/demo/selfRepairDemo.js";

// Self-repair demo: this test is CORRECT and should pass once the bug in
// src/demo/selfRepairDemo.ts is fixed. Sable's job is to make it green.
describe("self-repair demo", () => {
  it("sums 1..n", () => {
    expect(sumTo(5)).toBe(15); // 1 + 2 + 3 + 4 + 5
  });
});
