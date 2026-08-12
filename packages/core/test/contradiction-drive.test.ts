import { describe, it, expect } from "vitest";
import type { EmbeddingProvider } from "../src/embeddings/EmbeddingProvider.js";
import type { ResearchNet } from "../src/research/ResearchRunner.js";
import { KnowledgeVault } from "../src/research/KnowledgeVault.js";
import { Aeon } from "../src/research/Aeon.js";

// Embedder where "X" and "not X" collide, so a claim and its negation are detected
// as a near-duplicate with opposite polarity → a contradiction the reconciler records.
function idEmbedder(): EmbeddingProvider {
  const key = (t: string) => t.toLowerCase().replace(/\bnot \b/g, "").replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();
  const vocab = ["the wasm memory is linear"];
  return {
    id: "id",
    async embed(texts) {
      return texts.map((t) => {
        const k = key(t);
        return vocab.map((v) => (k.includes(v) || v.includes(k) ? 1 : 0.001));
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

async function aeonWithContradiction(): Promise<Aeon> {
  const v = new KnowledgeVault(idEmbedder());
  const s = v.addSource({ title: "x", type: "primary" });
  await v.addClaim({ statement: "The wasm memory is linear", sourceIds: [s.id] });
  await v.addClaim({ statement: "The wasm memory is not linear", sourceIds: [s.id] });
  expect(v.getContradictions().length).toBeGreaterThan(0); // sanity: the contradiction exists
  return new Aeon({ embedder: idEmbedder(), net: fakeNet(), snapshot: { missions: [], vault: v.snapshot(), reports: [] } });
}

describe("Aeon's contradiction-resolution drive (a proto-will to be coherent)", () => {
  it("dispatches a high-priority mission to resolve an unresolved contradiction", async () => {
    const aeon = await aeonWithContradiction();
    const before = aeon.pendingMissions();
    const m = aeon.enqueueContradictionResolution();
    expect(m).toBeDefined();
    expect(m?.origin).toBe("aeon");
    expect(m?.question.toLowerCase()).toContain("contradiction");
    expect(aeon.pendingMissions()).toBe(before + 1);
  });

  it("does not chase the same contradiction forever (dedup by id)", async () => {
    const aeon = await aeonWithContradiction();
    aeon.enqueueContradictionResolution();
    const after = aeon.pendingMissions();
    expect(aeon.enqueueContradictionResolution()).toBeUndefined(); // already seeded
    expect(aeon.pendingMissions()).toBe(after);
  });

  it("no contradictions → nothing to resolve", async () => {
    const v = new KnowledgeVault(idEmbedder());
    const s = v.addSource({ title: "x", type: "primary" });
    await v.addClaim({ statement: "The wasm memory is linear", sourceIds: [s.id] });
    const aeon = new Aeon({ embedder: idEmbedder(), net: fakeNet(), snapshot: { missions: [], vault: v.snapshot(), reports: [] } });
    expect(aeon.enqueueContradictionResolution()).toBeUndefined();
  });
});
