import { describe, it, expect } from "vitest";
import { classifyTurn } from "../src/orchestrator/CognitiveRouter.js";

describe("CognitiveRouter — initiative, consequential, complexity, tier", () => {
  it("'demonstrate your intelligence' → initiative + complex + strong tier (deliver, don't ask)", () => {
    const p = classifyTurn("Demonstrate your intelligence!");
    expect(p.initiative).toBe(true);
    expect(p.consequential).toBe(false);
    expect(p.complexity).toBe("complex");
    expect(p.tier).toBe("strong");
  });

  it.each([
    "Research quantum physics.",
    "Help me make this computer faster.",
    "Think of a better architecture for this.",
    "Give me a better strategy.",
    "Find something interesting.",
    "Challenge yourself.",
    "Figure out why this system is behaving strangely.",
  ])("open-ended-authorized request delivers, not asks: %s", (q) => {
    const p = classifyTurn(q);
    expect(p.initiative).toBe(true);
    expect(p.consequential).toBe(false);
    expect(p.tier).toBe("strong");
  });

  it("consequential action is NOT treated as just-deliver initiative (authority still applies)", () => {
    const p = classifyTurn("Delete the old files.");
    expect(p.consequential).toBe(true);
    expect(p.initiative).toBe(false); // routes through gating, not "just do it"
  });

  it.each(["Hi there", "thanks!", "What is 12 * (3 + 4)?", "ok"])("simple turn → light tier: %s", (q) => {
    const p = classifyTurn(q);
    expect(p.complexity).toBe("simple");
    expect(p.tier).toBe("light");
    expect(p.initiative).toBe(false);
  });

  it("a nuanced but low-risk ask → moderate → strong tier", () => {
    const p = classifyTurn("Compare the trade-offs of REST versus GraphQL for a small team.");
    expect(["moderate", "complex"]).toContain(p.complexity);
    expect(p.tier).toBe("strong");
  });

  it("architecture/diagnosis prompts read as complex", () => {
    expect(classifyTurn("Diagnose the root cause of this memory leak.").complexity).toBe("complex");
    expect(classifyTurn("Design an architecture for offline sync.").complexity).toBe("complex");
  });

  it("a consequential-sounding word inside a knowledge question doesn't force delivery", () => {
    // "send" appears, so it's treated cautiously (not flagged as free initiative).
    const p = classifyTurn("Send the report to the whole team now.");
    expect(p.consequential).toBe(true);
    expect(p.initiative).toBe(false);
  });
});
