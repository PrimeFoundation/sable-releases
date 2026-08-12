import { describe, it, expect } from "vitest";
import type { EmbeddingProvider } from "../src/embeddings/EmbeddingProvider.js";
import type { ResearchNet, ResearchModel } from "../src/research/ResearchRunner.js";
import { KnowledgeVault } from "../src/research/KnowledgeVault.js";
import { Aeon } from "../src/research/Aeon.js";

function bagEmbedder(): EmbeddingProvider {
  return {
    id: "bag",
    async embed(texts) {
      return texts.map((t) => {
        const w = new Set(t.toLowerCase().split(/\W+/).filter(Boolean));
        return ["memory", "agent", "vector", "fact", "systems"].map((v) => (w.has(v) ? 1 : 0));
      });
    },
  };
}
function fakeNet(): ResearchNet {
  return {
    async webSearch() {
      return [{ title: "S", url: "https://developer.mozilla.org/x" }];
    },
    async fetchUrl(url) {
      return { ok: true, title: url, text: "text" };
    },
  };
}
const consolidationModel: ResearchModel = {
  async synthesize() {
    return "Memory systems encode, consolidate, and recall information; repeated activation strengthens associations. Well established: consolidation benefits from rest. Uncertain: precise capacity limits and interference effects.";
  },
};

async function aeonForTopic(topic: string, n: number, model?: ResearchModel): Promise<Aeon> {
  const v = new KnowledgeVault(bagEmbedder());
  const s = v.addSource({ title: "x", type: "primary" });
  for (let i = 0; i < n; i++) await v.addClaim({ statement: `fact ${i} about ${topic}`, sourceIds: [s.id] });
  return new Aeon({ embedder: bagEmbedder(), net: fakeNet(), model, snapshot: { missions: [], vault: v.snapshot(), reports: [], interests: [topic] } });
}

describe("Aeon consolidation — claims into connected understanding ('sleep')", () => {
  it("distills a topic's claims into one stored understanding", async () => {
    const aeon = await aeonForTopic("memory", 6, consolidationModel);
    const u = await aeon.consolidate();
    expect(u).toBeDefined();
    expect(u?.topic).toBe("memory");
    expect(u?.summary.length).toBeGreaterThan(40);
    expect(u?.claimIds.length).toBeGreaterThanOrEqual(3);
    expect(aeon.listUnderstandings()).toHaveLength(1);
    // Sable can find it by topic (the brother→sister retrieval link).
    expect(aeon.matchUnderstandings("what do we know about memory?")).toHaveLength(1);
  });

  it("consolidates dense vault clusters even with NO interests set (self-directed)", async () => {
    const v = new KnowledgeVault(bagEmbedder());
    const s = v.addSource({ title: "x", type: "primary" });
    for (let i = 0; i < 6; i++) await v.addClaim({ statement: `fact ${i} about memory`, sourceIds: [s.id] });
    const aeon = new Aeon({ embedder: bagEmbedder(), net: fakeNet(), model: consolidationModel, snapshot: { missions: [], vault: v.snapshot(), reports: [], interests: [] } });
    const u = await aeon.consolidate();
    expect(u).toBeDefined();
    expect(u?.topic).toBe("memory"); // mined from what he actually accumulated, not an interest list
  });

  it("guards: needs a model AND enough relevant claims", async () => {
    expect(await (await aeonForTopic("memory", 6)).consolidate()).toBeUndefined(); // no model
    expect(await (await aeonForTopic("memory", 1, consolidationModel)).consolidate()).toBeUndefined(); // too few
  });

  it("persists across snapshot/restore and refines the SAME understanding (no dupes)", async () => {
    const aeon = await aeonForTopic("memory", 6, consolidationModel);
    await aeon.consolidate();
    const restored = new Aeon({ embedder: bagEmbedder(), net: fakeNet(), model: consolidationModel, snapshot: aeon.snapshot() });
    expect(restored.listUnderstandings()).toHaveLength(1);
    const before = restored.listUnderstandings()[0]!;
    const again = await restored.consolidate();
    expect(again?.id).toBe(before.id); // updated in place, not duplicated
    expect(restored.listUnderstandings()).toHaveLength(1);
  });
});
