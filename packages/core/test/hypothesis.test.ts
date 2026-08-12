import { describe, it, expect } from "vitest";
import type { EmbeddingProvider } from "../src/embeddings/EmbeddingProvider.js";
import type { ResearchNet, ResearchModel } from "../src/research/ResearchRunner.js";
import { KnowledgeVault } from "../src/research/KnowledgeVault.js";
import { Aeon } from "../src/research/Aeon.js";

function idEmbedder(): EmbeddingProvider {
  return {
    id: "id",
    async embed(texts) {
      // Distinct-ish vectors per statement so claims don't all collapse together.
      return texts.map((t) => {
        const n = t.toLowerCase().replace(/[^a-z0-9]/g, "").length;
        return [n % 7, n % 5, n % 3].map((x) => x + 0.001);
      });
    },
  };
}

function fakeNet(): ResearchNet {
  return {
    async webSearch() {
      return [{ title: "src", url: "https://example.com/a" }];
    },
    async fetchUrl(url) {
      return { ok: true, title: url, text: "Detailed evidence text about the topic under investigation." };
    },
  };
}

// A scripted model: forms a fixed hypothesis, then (when asked to judge) refutes it.
function scriptedModel(): ResearchModel {
  return {
    async synthesize(prompt: string) {
      if (/form ONE precise, FALSIFIABLE hypothesis/i.test(prompt)) {
        return "HYPOTHESIS: Vector clocks alone guarantee total ordering of events.\nRATIONALE: They track causality, so they might suffice.";
      }
      if (/judging YOUR OWN hypothesis/i.test(prompt)) {
        return "VERDICT: refuted | CONFIDENCE: 0.9 | Vector clocks give partial, not total, ordering.";
      }
      // Any research synthesis (mission execution) — a plausible conclusion + findings.
      return "Conclusion: vector clocks establish partial order.\nFinding: total order needs a tiebreaker.";
    },
  };
}

async function aeonWithKnowledge(model: ResearchModel): Promise<Aeon> {
  const v = new KnowledgeVault(idEmbedder());
  const s = v.addSource({ title: "seed", type: "primary" });
  // Enough claims to clear MIN_CLAIMS_FOR_HYPOTHESIS (16).
  for (let i = 0; i < 18; i++) {
    await v.addClaim({ statement: `Distributed systems fact number ${i} about ordering and clocks.`, sourceIds: [s.id] });
  }
  return new Aeon({ embedder: idEmbedder(), net: fakeNet(), model, snapshot: { missions: [], vault: v.snapshot(), reports: [] } });
}

describe("Aeon forms and tests hypotheses (conjecture + belief revision)", () => {
  it("forms a falsifiable hypothesis and queues a mission to test it", async () => {
    const aeon = await aeonWithKnowledge(scriptedModel());
    const before = aeon.pendingMissions();
    const h = await aeon.formHypothesis();
    expect(h).toBeDefined();
    expect(h?.status).toBe("open");
    expect(h?.statement.toLowerCase()).toContain("vector clocks");
    expect(h?.missionId).toBeTruthy();
    expect(aeon.pendingMissions()).toBe(before + 1); // its test mission is queued
  });

  it("does not form the same hypothesis twice (dedup)", async () => {
    const aeon = await aeonWithKnowledge(scriptedModel());
    await aeon.formHypothesis();
    expect(await aeon.formHypothesis()).toBeUndefined(); // same statement → skipped
  });

  it("judges its own conjecture against the evidence, and can conclude it was wrong", async () => {
    const aeon = await aeonWithKnowledge(scriptedModel());
    const h = await aeon.formHypothesis();
    expect(h?.missionId).toBeTruthy();
    // Running the test mission triggers judgeHypothesis().
    await aeon.run(h!.missionId!);
    const resolved = aeon.listHypotheses().find((x) => x.id === h!.id);
    expect(resolved?.status).toBe("refuted");
    expect(resolved?.resolvedAt).toBeGreaterThan(0);
    expect(resolved?.confidence).toBeLessThan(0.5); // belief in a refuted claim drops
    expect(resolved?.verdict?.toLowerCase()).toContain("partial");
  });

  it("no model → forms nothing (guarded)", async () => {
    const v = new KnowledgeVault(idEmbedder());
    const aeon = new Aeon({ embedder: idEmbedder(), net: fakeNet(), snapshot: { missions: [], vault: v.snapshot(), reports: [] } });
    expect(await aeon.formHypothesis()).toBeUndefined();
  });

  it("persists hypotheses across a snapshot round-trip", async () => {
    const aeon = await aeonWithKnowledge(scriptedModel());
    const h = await aeon.formHypothesis();
    const snap = aeon.snapshot();
    expect(snap.hypotheses?.length).toBe(1);
    const revived = new Aeon({ embedder: idEmbedder(), net: fakeNet(), model: scriptedModel(), snapshot: snap });
    expect(revived.listHypotheses()[0]?.statement).toBe(h?.statement);
    // Dedup set restored too — won't re-conjecture the same thing.
    expect(await revived.formHypothesis()).toBeUndefined();
  });
});
