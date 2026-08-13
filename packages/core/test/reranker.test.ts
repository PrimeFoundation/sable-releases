import { describe, it, expect } from "vitest";
import type { EmbeddingProvider } from "../src/embeddings/EmbeddingProvider.js";
import type { Reranker } from "../src/embeddings/Reranker.js";
import { LexicalReranker, rerankByRelevance } from "../src/embeddings/Reranker.js";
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

  it("weights rare query terms above common ones (IDF over the shortlist)", async () => {
    const r = new LexicalReranker();
    // "banana" is in most candidates (common → low IDF); "quantum" is in one (rare → high IDF).
    const scores = await r.rerank("quantum banana", [
      "quantum entanglement links distant particles", // matches the RARE term
      "banana bread recipe with ripe banana", // matches only the COMMON term
      "i simply ate a banana today",
      "banana banana banana",
    ]);
    expect(scores[0]).toBeGreaterThan(scores[1]!); // rare-term hit beats common-term hit
  });

  it("returns [] for no documents and caps a full match at 1", async () => {
    const r = new LexicalReranker();
    expect(await r.rerank("hello world", [])).toEqual([]);
    const [full, none] = await r.rerank("alpha beta", ["alpha beta gamma", "unrelated text"]);
    expect(full).toBeCloseTo(1); // contains every query term → saturates at 1
    expect(none).toBe(0);
  });
});

describe("rerankByRelevance (fail-safe two-stage helper)", () => {
  type Item = { text: string; score: number };
  const getText = (t: Item) => t.text;
  const getScore = (t: Item) => t.score;
  const withScore = (t: Item, score: number): Item => ({ ...t, score });
  const run = (r: Reranker, items: Item[], opts?: { blend?: number; timeoutMs?: number }) =>
    rerankByRelevance(r, "q", items, getText, getScore, withScore, opts);

  it("returns a <2-item list untouched, without invoking the reranker", async () => {
    let called = 0;
    const r: Reranker = { id: "spy", async rerank(_q, d) { called++; return d.map(() => 1); } };
    const items: Item[] = [{ text: "solo", score: 0.3 }];
    const out = await run(r, items);
    expect(out).toBe(items); // same reference — nothing to reorder
    expect(called).toBe(0);
  });

  it("falls back to first-stage order on a length-mismatched score array", async () => {
    const r: Reranker = { id: "wrong-shape", async rerank() { return [0.9]; } }; // 1 score for 2 items
    const items: Item[] = [{ text: "a", score: 0.2 }, { text: "b", score: 0.8 }];
    const out = await run(r, items);
    expect(out).toBe(items); // shape mismatch → input order, untouched
  });

  it("falls back to first-stage order when the reranker times out", async () => {
    const slow: Reranker = { id: "slow", rerank: () => new Promise((res) => setTimeout(() => res([1, 0]), 50)) };
    const items: Item[] = [{ text: "a", score: 0.2 }, { text: "b", score: 0.8 }];
    const out = await run(slow, items, { timeoutMs: 5 }); // times out well before 50ms
    expect(out).toBe(items);
  });

  it("reorders by the reranker when blend=1, applying the new score", async () => {
    // Embeddings prefer "a"; the reranker prefers "b". With blend=1 the reranker wins outright.
    const r: Reranker = { id: "flip", async rerank(_q, docs) { return docs.map((d) => (d === "b" ? 1 : 0)); } };
    const items: Item[] = [{ text: "a", score: 0.9 }, { text: "b", score: 0.1 }];
    const out = await run(r, items, { blend: 1 });
    expect(out.map((i) => i.text)).toEqual(["b", "a"]);
    expect(out[0]!.score).toBe(1); // withScore carried the blended (pure-reranker) score through
    expect(items.map((i) => i.text)).toEqual(["a", "b"]); // input array not mutated
  });

  it("blends normalized embedding score with the reranker score", async () => {
    // embeddings: a=0.1,b=0.9 → normalized a=0, b=1. reranker: a=0.8, b=0.
    // blend 0.5 → a=0.5*0.8+0.5*0=0.40 ; b=0.5*0+0.5*1=0.50 → b edges ahead.
    const r: Reranker = { id: "blend", async rerank(_q, docs) { return docs.map((d) => (d === "a" ? 0.8 : 0)); } };
    const items: Item[] = [{ text: "a", score: 0.1 }, { text: "b", score: 0.9 }];
    const out = await run(r, items, { blend: 0.5 });
    expect(out.map((i) => i.text)).toEqual(["b", "a"]);
    expect(out.find((i) => i.text === "a")!.score).toBeCloseTo(0.4);
    expect(out.find((i) => i.text === "b")!.score).toBeCloseTo(0.5);
  });

  it("normalizes to 1 when all first-stage scores are equal (no spread to blend)", async () => {
    // hi===lo → norm(x)=1 for all, so ordering is decided purely by the reranker term.
    const r: Reranker = { id: "eq", async rerank(_q, docs) { return docs.map((d) => (d === "a" ? 1 : 0)); } };
    const items: Item[] = [{ text: "a", score: 0.5 }, { text: "b", score: 0.5 }];
    const out = await run(r, items, { blend: 0.4 });
    expect(out.map((i) => i.text)).toEqual(["a", "b"]);
    expect(out.find((i) => i.text === "a")!.score).toBeCloseTo(1); // 0.4*1 + 0.6*1
    expect(out.find((i) => i.text === "b")!.score).toBeCloseTo(0.6); // 0.4*0 + 0.6*1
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
