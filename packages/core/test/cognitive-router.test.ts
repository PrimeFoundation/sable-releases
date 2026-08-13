import { describe, it, expect } from "vitest";
import { classifyTurn, cognitiveDirective } from "../src/orchestrator/CognitiveRouter.js";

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

  it("a diagnostic prompt gets reasoning + adversarial (competing explanations, self-check)", () => {
    const p = classifyTurn("Diagnose the root cause of this memory leak.");
    expect(p.complexity).toBe("complex");
    expect(p.reasoning).toBe(true);
    expect(p.adversarial).toBe(true);
  });

  it("a decision ask gets the decision flag (weigh options against the owner's goals)", () => {
    const p = classifyTurn("Which is better for a small team, REST or GraphQL?");
    expect(p.decision).toBe(true);
  });

  it("keeps simple things simple — no reasoning/decision/adversarial on trivial turns", () => {
    for (const q of ["hi there", "thanks!", "What is 2 + 2?", "should i?"]) {
      const p = classifyTurn(q);
      expect(p.reasoning).toBe(false);
      expect(p.decision).toBe(false);
      expect(p.adversarial).toBe(false);
    }
  });
});

describe("cognitiveDirective — assembles only the pieces that apply", () => {
  it("a demonstration → INITIATIVE + REASON (it's complex)", () => {
    const d = cognitiveDirective(classifyTurn("Demonstrate your intelligence!"))!;
    expect(d).toContain("[INITIATIVE]");
    expect(d).toContain("[REASON]");
  });

  it("a complex decision/diagnosis → REASON + DECIDE + CHALLENGE", () => {
    const d = cognitiveDirective(classifyTurn("Diagnose the root cause and recommend which fix we should choose."))!;
    expect(d).toContain("[REASON]");
    expect(d).toContain("[DECIDE]");
    expect(d).toContain("[CHALLENGE]");
  });

  it("[#25] even a simple turn carries the VOICE directive (but no cognitive-depth pushes)", () => {
    const d = cognitiveDirective(classifyTurn("hi there"));
    expect(d).toContain("[VOICE]");
    expect(d).not.toContain("[INITIATIVE]");
    expect(d).not.toContain("[REASON]");
    expect(d).not.toContain("[DECIDE]");
    expect(d).not.toContain("[CHALLENGE]");
  });

  it("[#25] the VOICE directive is present on every turn — trivial, initiative, and complex", () => {
    for (const q of ["ok", "Demonstrate your intelligence!", "Diagnose the root cause and recommend a fix."]) {
      expect(cognitiveDirective(classifyTurn(q))).toContain("[VOICE]");
    }
  });

  it("[#25] the VOICE directive names the banned corporate reflexes", () => {
    const d = cognitiveDirective(classifyTurn("hello"));
    expect(d.toLowerCase()).toContain("how can i assist you");
  });

  it("a consequential action gets no initiative push", () => {
    const d = cognitiveDirective(classifyTurn("Delete the old files."));
    expect(d).not.toContain("[INITIATIVE]");
  });
});
