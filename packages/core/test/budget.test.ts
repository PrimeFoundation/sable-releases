import { describe, it, expect } from "vitest";
import { estimateTokens, fitToBudget } from "../src/context/budget.js";

describe("estimateTokens", () => {
  it("approximates ~4 chars per token", () => {
    expect(estimateTokens("12345678")).toBe(2);
    expect(estimateTokens("")).toBe(0);
  });
});

describe("fitToBudget", () => {
  const items = ["aaaa", "bbbb", "cccc"]; // 1 token each (4 chars)

  it("keeps the most-important items (front) until the budget is spent", () => {
    expect(fitToBudget(items, 2, (s) => s)).toEqual(["aaaa", "bbbb"]);
  });

  it("keeps everything when the budget is ample", () => {
    expect(fitToBudget(items, 100, (s) => s)).toEqual(items);
  });

  it("returns nothing for a zero/negative budget", () => {
    expect(fitToBudget(items, 0, (s) => s)).toEqual([]);
  });

  it("stops at an oversized item without skipping ahead", () => {
    const mixed = ["aaaa", "x".repeat(400), "bbbb"]; // 1, 100, 1
    expect(fitToBudget(mixed, 5, (s) => s)).toEqual(["aaaa"]);
  });
});
