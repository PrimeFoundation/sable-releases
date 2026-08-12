import { describe, it, expect } from "vitest";
import type { EmbeddingProvider } from "../src/embeddings/EmbeddingProvider.js";
import type { Reranker } from "../src/embeddings/Reranker.js";
import { LexicalReranker } from "../src/embeddings/Reranker.js";
import { KnowledgeVault } from "../src/research/KnowledgeVault.js";

// Embedder that makes every claim look EQUALLY similar to any query — so the bi-encoder
// alone cannot tell them apart and the reranker's ordering is what shows through.
function flatEmbedder(): EmbeddingProvider {
  return {
    id: "flat",
    async embed(texts) {
      return texts.map(() => [1, 0, 0]);
    },
  };
}

describe("LexicalReranker", () => {
  it("scores the passage that actually contains the query terms highest", async () => {
    const r = new LexicalReranker();
    const scores = await r.rerank("photosynthesis in chloroplasts", [
      "The mitochondria produce ATP through respiration.", // off-topic
      "Photosynthesis occurs in the chloroplasts of plant cells.", // on-topic
      "Cells have a nucleus and a membrane.", // generic
    ]);
    expect(scores[1]).toBeGreaterThan(scores[0]!);
    expect(scores[1]).toBeGreaterThan(scores[2]!);
  });

  it("returns zeros when the query has no content words", async () => {
    const r = new LexicalReranker();
    const scores = await r.rerank("the of a to", ["anything here", "and here"]);
    expect(scores).toEqual([0, 0]);
  });
});

describe("KnowledgeVault two-stage retrieval (rerank precision)", () => {
  async function seed(reranker?: Reranker): Promise<KnowledgeVault> {
    const v = new KnowledgeVault(flatEmbedder(), undefined, reranker);
    const s = v.addSource({ title: "s", type: "primary" });
    await v.addClaim({ statement: "Rust guarantees memory safety without a garbage collector.", sourceIds: [s.id] });
    await v.addClaim({ statement: "Bananas are a good source of potassium.", sourceIds: [s.id] });
    await v.addClaim({ statement: "The ownership model enforces borrow checking at compile time.", sourceIds: [s.id] });
    return v;
  }

  it("without a reranker, flat embeddings give no meaningful ordering", async () => {
    const v = await seed();
    const hits = await v.query("rust memory safety ownership", 3);
    expect(hits.length).toBe(3); // all returned, order is just insertion (embeddings are flat)
  });

  it("with the reranker, the on-topic claims surface to the top", async () => {
    const v = await seed(new LexicalReranker());
    const hits = await v.query("rust memory safety ownership", 2);
    const top = hits.map((h) => h.claim.statement).join(" | ").toLowerCase();
    expect(top).toContain("memory safety");
    expect(top).toContain("ownership");
    expect(top).not.toContain("potassium"); // the off-topic claim was pruned by the reranker
  });

  it("a failing reranker falls back to embedding order (never worse, never throws)", async () => {
    const broken: Reranker = {
      id: "broken",
      async rerank() {
        throw new Error("reranker down");
      },
    };
    const v = await seed(broken);
    const hits = await v.query("rust memory safety", 3);
    expect(hits.length).toBe(3); // still returns results, unbothered
  });
});
