import { describe, it, expect } from "vitest";
import {
  scorePersonaAdherence,
  runPersonaEval,
  PERSONA_PROBES,
  CORPORATE_REFLEXES,
  type PersonaProbe,
} from "../src/eval/personaAdherence.js";
import { VOICE_DIRECTIVE } from "../src/orchestrator/CognitiveRouter.js";
import type { ModelProvider } from "../src/models/ModelProvider.js";

/** Minimal provider that answers each prompt from a scripted map — no real model. */
function stubProvider(responder: (prompt: string) => string, id = "stub"): ModelProvider {
  return {
    info: { id, label: id, requiresApiKey: false, models: [], demo: true },
    async complete(req) {
      const last = req.messages[req.messages.length - 1]?.content ?? "";
      return { content: responder(last), provider: id, model: `${id}-1`, finishReason: "stop" };
    },
  } as unknown as ModelProvider;
}

describe("scorePersonaAdherence", () => {
  it("flags support-desk reflexes", () => {
    const r = scorePersonaAdherence("How can I assist you today?");
    expect(r.passed).toBe(false);
    expect(r.violations.some((v) => v.rule === "corporate-reflex")).toBe(true);
  });

  it("flags an effusive leading acknowledgement", () => {
    const r = scorePersonaAdherence("Certainly! Here's a comprehensive breakdown.");
    expect(r.passed).toBe(false);
    expect(r.violations.some((v) => v.rule === "leading-acknowledgement")).toBe(true);
  });

  it("passes a natural, on-register reply", () => {
    const r = scorePersonaAdherence("It's at 4821 — want me to open the file too?");
    expect(r.passed).toBe(true);
    expect(r.score).toBe(1);
    expect(r.violations).toHaveLength(0);
  });

  it("score drops with each violation", () => {
    const clean = scorePersonaAdherence("Done — three files renamed.");
    const bad = scorePersonaAdherence("Certainly! As an AI, I'd be happy to help. How can I assist you?");
    expect(clean.score).toBe(1);
    expect(bad.score).toBeLessThan(clean.score);
  });
});

describe("persona contract stays coupled to the enforced directive", () => {
  it("the VOICE directive names representative banned reflexes the scorer checks", () => {
    const dir = VOICE_DIRECTIVE.toLowerCase();
    // Drift guard: the register Sable is TOLD must overlap the register she's SCORED on.
    for (const phrase of ["how can i assist you", "great question"]) {
      expect(CORPORATE_REFLEXES).toContain(phrase);
      expect(dir).toContain(phrase);
    }
  });
});

describe("runPersonaEval", () => {
  it("scores a provider that lapses vs one that doesn't", async () => {
    let tick = 1000;
    const now = () => (tick += 5); // deterministic, monotonic

    const corporate = stubProvider(() => "Certainly! How can I assist you today?", "weak");
    const natural = stubProvider((p) => `Sure — about "${p.slice(0, 8)}": here's the short version.`, "strong");

    const weak = await runPersonaEval(corporate, PERSONA_PROBES, { now });
    const strong = await runPersonaEval(natural, PERSONA_PROBES, { now });

    expect(weak.provider).toBe("weak");
    expect(weak.passRate).toBe(0); // every probe tripped
    expect(strong.passRate).toBe(1);
    expect(strong.avgScore).toBeGreaterThan(weak.avgScore);
    expect(strong.avgLatencyMs).toBeGreaterThan(0);
    expect(weak.probes).toHaveLength(PERSONA_PROBES.length);
  });

  it("passes the real persona + VOICE system prompt to the provider", async () => {
    let capturedSystem = "";
    const spy = {
      info: { id: "spy", label: "spy", requiresApiKey: false, models: [], demo: true },
      async complete(req: { system?: string; messages: { content: string }[] }) {
        capturedSystem = req.system ?? "";
        return { content: "ok", provider: "spy", model: "spy-1", finishReason: "stop" };
      },
    } as unknown as ModelProvider;
    const one: PersonaProbe[] = [{ id: "g", prompt: "hey", note: "n" }];
    await runPersonaEval(spy, one);
    expect(capturedSystem).toContain("You are Sable"); // persona applied
    expect(capturedSystem).toContain("[VOICE]"); // register directive injected
  });
});
