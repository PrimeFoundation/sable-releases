import { describe, it, expect } from "vitest";
import { COGNITION } from "../src/research/cognition.js";

describe("cognitive rhythm invariants", () => {
  const { cadence, minClaims } = COGNITION;

  it("keeps the deliberate cadence ordering (a deep thinker, not a fact-hoarder)", () => {
    // Lower number = more frequent. He takes small study breaks most, forgets least.
    expect(cadence.study).toBeLessThan(cadence.curiosity);
    expect(cadence.curiosity).toBeLessThan(cadence.associate);
    expect(cadence.associate).toBeLessThan(cadence.hypothesize);
    expect(cadence.hypothesize).toBeLessThan(cadence.forget);
  });

  it("all cadences are positive whole numbers", () => {
    for (const v of Object.values(cadence)) {
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThan(0);
    }
  });

  it("gates higher-order acts behind enough knowledge, in the right order", () => {
    // Distilling one topic needs the least; conjecture needs the most grounding.
    expect(minClaims.understanding).toBeLessThan(minClaims.association);
    expect(minClaims.association).toBeLessThanOrEqual(minClaims.hypothesis);
    // Curiosity should be reachable no later than the acts that build on its output.
    expect(minClaims.curiosity).toBeLessThanOrEqual(minClaims.association);
  });

  it("keeps the higher-order thresholds attainable within a modest session", () => {
    // A guard against drift: if these creep too high, the mind never thinks in normal use.
    expect(minClaims.hypothesis).toBeLessThanOrEqual(20);
    expect(minClaims.association).toBeLessThanOrEqual(16);
  });
});
