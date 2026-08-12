import { describe, it, expect } from "vitest";
import type { EmbeddingProvider } from "../src/embeddings/EmbeddingProvider.js";
import type { ResearchNet, ResearchModel } from "../src/research/ResearchRunner.js";
import { Aeon } from "../src/research/Aeon.js";
import { ResearchScheduler } from "../src/research/ResearchScheduler.js";

function idEmbedder(): EmbeddingProvider {
  return { id: "id", async embed(t) { return t.map((s) => [s.length % 5, s.length % 3, s.length % 7].map((x) => x + 0.001)); } };
}

// A net that always returns a couple of readable sources.
function net(): ResearchNet {
  return {
    async webSearch(q) {
      return [{ title: `Source A for ${q}`, url: "https://ex.com/a" }, { title: `Source B for ${q}`, url: "https://ex.com/b" }];
    },
    async fetchUrl(url) {
      return { ok: true, title: url, text: "A passage of readable evidence about the topic under investigation, long enough to matter." };
    },
  };
}

// A stub model that returns VALID output for every prompt type the loop uses, so the
// whole pipeline (plan → extract → synthesize, plus curiosity/consolidate/hypothesis/
// association/judge) runs without throwing.
function model(): ResearchModel {
  return {
    async synthesize(prompt: string) {
      if (/research planner/i.test(prompt)) return "first query\nsecond query";
      if (/Extract only the facts/i.test(prompt)) return "[1] a relevant fact.\n[2] another relevant fact.";
      if (/consolidating your knowledge/i.test(prompt)) return "An integrated understanding of the topic: the mechanisms connect coherently and most of it is well established, though some threads remain open.";
      if (/form ONE precise, FALSIFIABLE hypothesis/i.test(prompt)) return "HYPOTHESIS: The topic exhibits a measurable threshold effect.\nRATIONALE: prior claims hint at nonlinearity.";
      if (/judging YOUR OWN hypothesis/i.test(prompt)) return "VERDICT: inconclusive | CONFIDENCE: 0.5 | the evidence is mixed.";
      if (/NON-OBVIOUS connection across domains/i.test(prompt)) return "NONE";
      if (/relentlessly curious/i.test(prompt)) return "What is the deeper mechanism behind the first topic?";
      // Default: a well-formed synthesis.
      return "CONCLUSION: A clear synthesized answer to the question.\nFINDINGS:\n- A cited, factual finding about the topic. [1]\n- A second cited finding worth keeping. [2]";
    },
  };
}

describe("Autonomous loop integration — the scheduler drives a real Aeon", () => {
  it("runs missions end-to-end and accumulates knowledge, without ever throwing", async () => {
    const aeon = new Aeon({ embedder: idEmbedder(), net: net(), model: model() });
    aeon.setInterests(["photonics", "graph theory"]);

    let clock = 0;
    const scheduler = new ResearchScheduler({
      aeon,
      isBusy: () => false,
      cooldownMs: 10,
      maxPerWindow: 100,
      windowMs: 1_000_000,
      now: () => clock,
    });
    scheduler.setEnabled(true);

    // Beat the loop many times, advancing the clock past the cooldown each time.
    for (let i = 0; i < 20; i++) {
      clock += 20;
      await scheduler.tick();
    }

    // The loop actually researched: claims landed in the Vault via real missions.
    expect(aeon.vaultCounts().claims).toBeGreaterThan(0);
    // The scheduler recorded runs within its budget window.
    expect(scheduler.status().runsInWindow).toBeGreaterThan(0);
    // A standing interest was seeded into an actual mission.
    expect(aeon.listMissions().length).toBeGreaterThan(0);
  });

  it("studies internally when the web budget is spent, instead of going idle", async () => {
    const aeon = new Aeon({ embedder: idEmbedder(), net: net(), model: model() });
    aeon.setInterests(["photonics", "graph theory", "topology"]); // more than the budget allows
    // Spy on internal study to prove idle beats become study, not nothing.
    let studyCalls = 0;
    const origStudy = aeon.studyInternally.bind(aeon);
    aeon.studyInternally = async () => {
      studyCalls++;
      await origStudy();
    };

    let clock = 0;
    const scheduler = new ResearchScheduler({ aeon, isBusy: () => false, cooldownMs: 10, maxPerWindow: 2, windowMs: 1_000_000, now: () => clock });
    scheduler.setEnabled(true);
    for (let i = 0; i < 20; i++) {
      clock += 20;
      await scheduler.tick();
    }

    expect(scheduler.status().runsInWindow).toBe(2); // web budget was hit and NEVER exceeded
    expect(studyCalls).toBeGreaterThan(0); // the remaining beats became internal study
  });

  it("does nothing while Sable is busy (interactivity is sacred)", async () => {
    const aeon = new Aeon({ embedder: idEmbedder(), net: net(), model: model() });
    aeon.setInterests(["astronomy"]);
    let clock = 0;
    const scheduler = new ResearchScheduler({ aeon, isBusy: () => true, cooldownMs: 10, now: () => clock });
    scheduler.setEnabled(true);
    for (let i = 0; i < 5; i++) {
      clock += 20;
      await scheduler.tick();
    }
    expect(aeon.vaultCounts().claims).toBe(0); // yielded entirely to the (busy) user turn
    expect(scheduler.status().runsInWindow).toBe(0);
  });
});
