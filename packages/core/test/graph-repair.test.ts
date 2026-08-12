import { describe, it, expect } from "vitest";
import type { EmbeddingProvider } from "../src/embeddings/EmbeddingProvider.js";
import { KnowledgeVault } from "../src/research/KnowledgeVault.js";

describe("Knowledge graph repair (0-links fix)", () => {
  it("re-indexes claims stranded while the embedder was down, then links them", async () => {
    let down = true;
    const flaky: EmbeddingProvider = {
      id: "flaky",
      async embed(texts) {
        if (down) throw new Error("embedder down");
        return texts.map(() => [1, 0, 0]); // identical → they should link once indexed
      },
    };
    const v = new KnowledgeVault(flaky);
    const s = v.addSource({ title: "s", type: "primary" });
    // Added while the embedder is down: stored WITH provenance, but never indexed.
    await v.addClaim({ statement: "Claim one about the topic.", sourceIds: [s.id] });
    await v.addClaim({ statement: "Claim two about the topic.", sourceIds: [s.id] });
    expect(v.indexStale()).toBe(true); // the exact 0-links root cause
    expect(v.counts().links).toBe(0);

    down = false; // the embedder recovers
    const { indexed, links } = await v.repairGraph();
    expect(indexed).toBe(2); // both re-embedded and indexed
    expect(v.indexStale()).toBe(false);
    expect(links).toBeGreaterThan(0); // now they can find each other and link
    expect(v.unlinkedClaimCount()).toBe(0);
  });

  it("indexStale is false for a healthy vault, and repairGraph is idempotent", async () => {
    const ok: EmbeddingProvider = { id: "ok", async embed(t) { return t.map(() => [1, 0, 0]); } };
    const v = new KnowledgeVault(ok);
    const s = v.addSource({ title: "s", type: "primary" });
    await v.addClaim({ statement: "A healthy indexed claim here.", sourceIds: [s.id] });
    await v.addClaim({ statement: "Another healthy indexed claim.", sourceIds: [s.id] });
    expect(v.indexStale()).toBe(false);
    const r = await v.repairGraph();
    expect(r.indexed).toBe(2);
    expect(v.indexStale()).toBe(false);
  });
});
