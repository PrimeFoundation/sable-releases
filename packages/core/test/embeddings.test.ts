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
