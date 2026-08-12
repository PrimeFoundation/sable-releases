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

  // Behavioral guards (properties, not exact wording) against generic-assistant drift.
  it("Sable is steered toward natural conversation, not support-desk phrasing", () => {
    const p = buildSystemPrompt({ memories: [] });
    // Names the corporate reflexes it must avoid.
    expect(p).toContain("Certainly");
    expect(p).toContain("I'd be happy to");
    // Register adapts to the moment.
    expect(p.toLowerCase()).toContain("register");
    // Machinery stays invisible even on success.
    expect(p.toLowerCase()).toContain("machinery invisible");
    // Naturalness must never override truthfulness.
    expect(p.toLowerCase()).toContain("that failed");
  });

  it("personality is asserted as model-independent (no drift across routing)", () => {
    expect(buildSystemPrompt({ memories: [] }).toLowerCase()).toContain("whichever model is doing the thinking");
  });

  it("Sable and Aeon do not read as the same voice", () => {
    const sable = buildSystemPrompt({ memories: [] });
    // Distinct anchor traits: Sable warm/present/acts; Aeon patient/scholarly/studies.
    expect(sable).toContain("warm");
    expect(AEON_PERSONA.toLowerCase()).toContain("scholarly");
    expect(sable).not.toEqual(AEON_PERSONA);
  });
});
