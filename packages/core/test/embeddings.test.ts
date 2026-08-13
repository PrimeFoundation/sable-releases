import { describe, it, expect } from "vitest";
import { cosineSimilarity, type EmbeddingProvider } from "../src/embeddings/EmbeddingProvider.js";
import { VectorStore } from "../src/embeddings/VectorStore.js";
import { SemanticIndex } from "../src/embeddings/SemanticIndex.js";

describe("cosineSimilarity", () => {
  it("is 1 for identical, 0 for orthogonal, -1 for opposite", () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosineSimilarity([1, 0], [-1, 0])).toBeCloseTo(-1);
  });
  it("ignores magnitude (direction only)", () => {
    expect(cosineSimilarity([2, 0], [5, 0])).toBeCloseTo(1);
  });
  it("returns 0 for a zero vector", () => {
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
  });
});

describe("VectorStore", () => {
  it("returns the closest vectors, highest score first, honoring topK", () => {
    const s = new VectorStore<string>();
    s.add("east", [1, 0], "east");
    s.add("north", [0, 1], "north");
    s.add("northeast", [1, 1], "northeast");
    const hits = s.search([1, 0.2], 2);
    expect(hits.map((h) => h.id)).toEqual(["east", "northeast"]);
    expect(hits[0]!.score).toBeGreaterThan(hits[1]!.score);
  });
  it("filters by minScore and supports add/remove/size", () => {
    const s = new VectorStore<null>();
    s.add("a", [1, 0], null);
    s.add("b", [-1, 0], null);
    expect(s.size()).toBe(2);
    const hits = s.search([1, 0], 5, 0.5); // only positive-similarity items
    expect(hits.map((h) => h.id)).toEqual(["a"]);
    s.remove("a");
    expect(s.size()).toBe(1);
  });
  it("round-trips through JSON", () => {
    const s = new VectorStore<number>();
    s.add("x", [0.1, 0.2, 0.3], 42);
    const restored = VectorStore.fromJSON(s.toJSON());
    expect(restored.get("x")?.payload).toBe(42);
    expect(restored.search([0.1, 0.2, 0.3], 1)[0]!.id).toBe("x");
  });

  describe("bounded top-K search", () => {
    // Brute-force reference: score all, stable descending sort (insertion-order tie-break), slice.
    const reference = (s: VectorStore<null>, q: number[], topK: number, minScore = -Infinity) => {
      const scored = s.all().map((it, i) => ({ id: it.id, score: cosineSimilarity(q, it.vector), seq: i }));
      const kept = scored.filter((h) => h.score >= minScore).sort((a, b) => b.score - a.score || a.seq - b.seq);
      return (topK < 0 ? kept : kept.slice(0, topK)).map((h) => h.id);
    };

    // Deterministic spread of 2-D unit-ish vectors at varying angles — many distinct scores.
    const spread = () => {
      const s = new VectorStore<null>();
      for (let i = 0; i < 40; i++) {
        const a = (i * 9973) % 360; // pseudo-scattered angles, no RNG (reproducible)
        s.add(`v${i}`, [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)], null);
      }
      return s;
    };

    it("matches a brute-force full sort across every topK", () => {
      const s = spread();
      const q = [0.6, -0.3];
      for (const k of [1, 2, 5, 13, 39, 40, 100]) {
        expect(s.search(q, k).map((h) => h.id)).toEqual(reference(s, q, k));
      }
    });

    it("matches brute force when minScore prunes candidates", () => {
      const s = spread();
      const q = [1, 0];
      for (const k of [1, 3, 10]) {
        expect(s.search(q, k, 0.5).map((h) => h.id)).toEqual(reference(s, q, k, 0.5));
      }
    });

    it("breaks score ties by insertion order (earliest wins the last slot)", () => {
      const s = new VectorStore<null>();
      for (let i = 0; i < 8; i++) s.add(`t${i}`, [1, 0], null); // all identical → all score 1.0
      // Earliest-inserted survive the cut, in order — same as the old stable sort.
      expect(s.search([1, 0], 3).map((h) => h.id)).toEqual(["t0", "t1", "t2"]);
      expect(s.search([1, 0], 8).map((h) => h.id)).toEqual(["t0", "t1", "t2", "t3", "t4", "t5", "t6", "t7"]);
    });

    it("keeps the earlier item when a tie straddles the topK boundary", () => {
      const s = new VectorStore<null>();
      s.add("lowA", [1, 0], null); // score 0.5 vs query below
      s.add("lowB", [1, 0], null); // score 0.5 — the tie that must be dropped for topK=2
      s.add("high", [1, 1], null); // strictly higher score
      const q = [1, 1];
      // high wins, then the earlier of the two tied 0.5s (lowA); lowB is evicted.
      expect(s.search(q, 2).map((h) => h.id)).toEqual(["high", "lowA"]);
    });

    it("returns [] for topK 0 and every ranked item for negative topK", () => {
      const s = spread();
      const q = [0.2, 0.9];
      expect(s.search(q, 0)).toEqual([]);
      expect(s.search(q, -1).map((h) => h.id)).toEqual(reference(s, q, -1));
      expect(s.search(q, -1).length).toBe(40);
    });
  });
});

/** A deterministic bag-of-words embedder: each known word is one dimension. */
function fakeEmbedder(vocab: string[]): EmbeddingProvider {
  return {
    id: "fake",
    dimensions: vocab.length,
    async embed(texts) {
      return texts.map((t) => {
        const words = new Set(t.toLowerCase().split(/\W+/).filter(Boolean));
        return vocab.map((w) => (words.has(w) ? 1 : 0));
      });
    },
  };
}

describe("SemanticIndex", () => {
  const vocab = ["dog", "puppy", "car", "engine", "coffee"];

  it("finds items by meaning (overlapping concepts rank higher)", async () => {
    const idx = new SemanticIndex<string>(fakeEmbedder(vocab));
    await idx.addMany([
      { id: "1", text: "the dog is a puppy", payload: "pets" },
      { id: "2", text: "the car has an engine", payload: "vehicles" },
      { id: "3", text: "I drink coffee", payload: "drinks" },
    ]);
    const hits = await idx.search("puppy dog", 1);
    expect(hits[0]!.payload).toBe("pets");
  });

  it("addMany batches, size/remove work, and search respects topK", async () => {
    const idx = new SemanticIndex<string>(fakeEmbedder(vocab));
    await idx.addMany([
      { id: "a", text: "car engine", payload: "a" },
      { id: "b", text: "dog puppy", payload: "b" },
    ]);
    expect(idx.size()).toBe(2);
    const hits = await idx.search("engine car", 5);
    expect(hits[0]!.id).toBe("a");
    idx.remove("a");
    expect(idx.size()).toBe(1);
  });

  it("snapshots and restores without re-embedding", async () => {
    const idx = new SemanticIndex<string>(fakeEmbedder(vocab));
    await idx.add("k", "coffee", "drink");
    const snap = idx.snapshot();
    const restored = SemanticIndex.restore(fakeEmbedder(vocab), snap);
    const hits = await restored.search("coffee", 1);
    expect(hits[0]!.payload).toBe("drink");
  });
});
