import { describe, it, expect } from "vitest";
import { SableCore } from "../src/SableCore.js";
import { MemoryStorageAdapter } from "../src/infrastructure/storage/StorageAdapter.js";
import type { EmbeddingProvider } from "../src/embeddings/EmbeddingProvider.js";

function bagEmbedder(): EmbeddingProvider {
  return {
    id: "bag",
    async embed(texts) {
      return texts.map((t) => {
        const w = new Set(t.toLowerCase().split(/\W+/).filter(Boolean));
        return ["alpha", "beta", "gamma"].map((v) => (w.has(v) ? 1 : 0));
      });
    },
  };
}

describe("mindSnapshot — Aeon's inner life, made legible", () => {
  it("returns a compact, well-shaped summary when Aeon is available", async () => {
    const sable = new SableCore({ storage: new MemoryStorageAdapter(), embedder: bagEmbedder(), logSinks: [], autoDetectProvider: false });
    await sable.init();
    const snap = sable.mindSnapshot();
    expect(snap).toBeDefined();
    // Fresh mind: everything present and zeroed, no crashes on empty state.
    expect(snap!.understandings.count).toBe(0);
    expect(snap!.hypotheses).toMatchObject({ count: 0, open: 0, supported: 0, refuted: 0, inconclusive: 0 });
    expect(snap!.insights.count).toBe(0);
    expect(snap!.focus).toBeUndefined();
  });

  it("is undefined when Aeon is unavailable (no embedder)", async () => {
    const sable = new SableCore({ storage: new MemoryStorageAdapter(), logSinks: [], autoDetectProvider: false });
    await sable.init();
    expect(sable.mindSnapshot()).toBeUndefined();
  });
});
