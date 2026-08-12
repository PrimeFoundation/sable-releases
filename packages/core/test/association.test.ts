import { describe, it, expect } from "vitest";
import type { EmbeddingProvider } from "../src/embeddings/EmbeddingProvider.js";
import type { ResearchNet, ResearchModel } from "../src/research/ResearchRunner.js";
import { KnowledgeVault } from "../src/research/KnowledgeVault.js";
import { Aeon } from "../src/research/Aeon.js";

// neuron ≈ ant (cosine 0.5 — analogy band); fillers are one-hot islands (cosine 0).
function analogyEmbedder(): EmbeddingProvider {
  return {
    id: "ana",
    async embed(texts) {
      return texts.map((t) => {
        const v = new Array(13).fill(0);
        const s = t.toLowerCase();
        if (s.includes("neuron")) {
          v[0] = 1;
          v[1] = 1;
        } else if (s.includes("ant")) {
          v[0] = 1;
          v[2] = 1;
        } else {
          const m = s.match(/number (\d+)/);
          v[3 + ((m ? Number(m[1]) : 0) % 9)] = 1;
        }
        return v;
      });
    },
  };
}
function fakeNet(): ResearchNet {
  return {
    async webSearch() {
      return [];
    },
    async fetchUrl(url) {
      return { ok: true, title: url, text: "text" };
    },
  };
}
function model(kind: "insight" | "none" | "prediction"): ResearchModel {
  return {
    async synthesize(prompt: string) {
      if (/NON-OBVIOUS connection across domains/i.test(prompt)) {
        if (kind === "none") return "NONE";
        const base =
          "INSIGHT: Both neural networks and ant colonies achieve global order through simple local interactions.\nQUESTION: Can stigmergic coordination improve distributed neural training?";
        return kind === "prediction"
          ? `${base}\nPREDICTION: Adding pheromone-style decay to gradient sharing will speed convergence on sparse-reward tasks.`
          : `${base}\nPREDICTION: none`;
      }
      return "generic";
    },
  };
}

async function aeonWithDomains(m: ResearchModel): Promise<Aeon> {
  const v = new KnowledgeVault(analogyEmbedder());
  const brain = v.addSource({ title: "neuroscience text", type: "primary" });
  const bio = v.addSource({ title: "entomology text", type: "primary" });
  const filler = v.addSource({ title: "misc", type: "primary" });
  await v.addClaim({ statement: "A neuron fires when its inputs cross a threshold.", sourceIds: [brain.id], confidence: 0.7 });
  await v.addClaim({ statement: "An ant deposits pheromone to recruit nestmates.", sourceIds: [bio.id], confidence: 0.7 });
  for (let i = 0; i < 10; i++) {
    await v.addClaim({ statement: `Unrelated fact number ${i} concerning widgets.`, sourceIds: [filler.id], confidence: 0.6 });
  }
  return new Aeon({ embedder: analogyEmbedder(), net: fakeNet(), model: m, snapshot: { missions: [], vault: v.snapshot(), reports: [] } });
}

describe("Aeon draws cross-domain associations (the closest thing to original thought)", () => {
  it("connects two claims from different domains and seeds a question from the insight", async () => {
    const aeon = await aeonWithDomains(model("insight"));
    const before = aeon.pendingMissions();
    const ins = await aeon.findAssociation();
    expect(ins).toBeDefined();
    expect(ins?.statement.toLowerCase()).toContain("local");
    expect(ins?.question.length).toBeGreaterThan(12);
    expect(aeon.listInsights().length).toBe(1);
    expect(aeon.pendingMissions()).toBe(before + 1); // the insight's question becomes a mission
  });

  it("closes the loop: an analogy's PREDICTION becomes a hypothesis he tests", async () => {
    const aeon = await aeonWithDomains(model("prediction"));
    const before = aeon.pendingMissions();
    const ins = await aeon.findAssociation();
    expect(ins).toBeDefined();
    // Both the exploratory question AND the hypothesis-test mission are queued.
    expect(aeon.pendingMissions()).toBe(before + 2);
    expect(aeon.listHypotheses()).toHaveLength(1);
    expect(aeon.listHypotheses()[0]!.statement.toLowerCase()).toContain("pheromone-style decay");
    expect(aeon.listHypotheses()[0]!.rationale.toLowerCase()).toContain("cross-domain insight");
  });

  it("no prediction → an insight without a hypothesis (question only)", async () => {
    const aeon = await aeonWithDomains(model("insight"));
    const before = aeon.pendingMissions();
    await aeon.findAssociation();
    expect(aeon.pendingMissions()).toBe(before + 1); // just the question mission
    expect(aeon.listHypotheses()).toHaveLength(0);
  });

  it("does not draw the same association twice (dedup by pair)", async () => {
    const aeon = await aeonWithDomains(model("insight"));
    await aeon.findAssociation();
    expect(await aeon.findAssociation()).toBeUndefined(); // the only cross-domain pair is already seeded
  });

  it("does not force a link when there isn't one (model says NONE)", async () => {
    const aeon = await aeonWithDomains(model("none"));
    expect(await aeon.findAssociation()).toBeUndefined();
    expect(aeon.listInsights().length).toBe(0);
  });

  it("guarded: no model, or too few claims → nothing", async () => {
    const v = new KnowledgeVault(analogyEmbedder());
    const noModel = new Aeon({ embedder: analogyEmbedder(), net: fakeNet(), snapshot: { missions: [], vault: v.snapshot(), reports: [] } });
    expect(await noModel.findAssociation()).toBeUndefined();
    // Model present but only a couple of claims — below the association threshold.
    const s = v.addSource({ title: "x", type: "primary" });
    await v.addClaim({ statement: "A neuron fires past a threshold.", sourceIds: [s.id] });
    const tooFew = new Aeon({ embedder: analogyEmbedder(), net: fakeNet(), model: model("insight"), snapshot: { missions: [], vault: v.snapshot(), reports: [] } });
    expect(await tooFew.findAssociation()).toBeUndefined();
  });

  it("persists insights across a snapshot round-trip and won't re-draw them", async () => {
    const aeon = await aeonWithDomains(model("insight"));
    const ins = await aeon.findAssociation();
    const revived = new Aeon({ embedder: analogyEmbedder(), net: fakeNet(), model: model("insight"), snapshot: aeon.snapshot() });
    expect(revived.listInsights()[0]?.statement).toBe(ins?.statement);
    expect(await revived.findAssociation()).toBeUndefined(); // pair still deduped
  });
});
