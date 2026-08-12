import { describe, it, expect } from "vitest";
import { AEON_PERSONA, buildSystemPrompt } from "../src/context/persona.js";

describe("Distinct sibling personalities", () => {
  it("Aeon has his own character, distinct from Sable's", () => {
    expect(AEON_PERSONA).toContain("Aeon");
    expect(AEON_PERSONA.toLowerCase()).toContain("scholarly"); // Aeon's voice
    expect(AEON_PERSONA.toLowerCase()).toContain("evidence"); // grounded in provenance
    // Aeon is explicitly NOT Sable.
    expect(AEON_PERSONA).toContain("NOT Sable");
  });

  it("Sable is told they are two different minds who may disagree, with Aeon grounded", () => {
    const p = buildSystemPrompt({ memories: [] }).toLowerCase();
    expect(p).toContain("two different minds");
    expect(p).toContain("allowed to disagree");
    expect(p).toContain("aeon has actually studied"); // defer to his grounded research
  });
});
