import { describe, it, expect } from "vitest";
import type { EmbeddingProvider } from "../src/embeddings/EmbeddingProvider.js";
import { KnowledgeVault } from "../src/research/KnowledgeVault.js";

const DAY = 24 * 60 * 60 * 1000;

// Keyword-bucket embedder: statements sharing a bucket word collide (score 1.0),
// so we can force claims to be connected (share a word) or isolated (unique word).
function bucketEmbedder(): EmbeddingProvider {
  const has = (t: string, w: string) => (t.toLowerCase().includes(w) ? 1 : 0.001);
  return {
    id: "bucket",
    async embed(texts) {
      return texts.map((t) => [has(t, "alpha"), has(t, "island"), has(t, "gamma"), has(t, "delta")]);
    },
  };
}

// Embedder that fails: claims are kept (with provenance) but un-indexed and unlinked —
// so every claim is a guaranteed island. Lets us test island pruning + the per-pass cap
// without fighting embedding-similarity thresholds.
function offlineEmbedder(): EmbeddingProvider {
  return {
    id: "offline",
    async embed() {
      throw new Error("embedder offline");
    },
  };
}

function vault(embedder: EmbeddingProvider = bucketEmbedder()): KnowledgeVault {
  const v = new KnowledgeVault(embedder);
  v.addSource({ title: "s", type: "primary" });
  return v;
}
const future = () => Date.now() + 400 * DAY; // old + past every freshness horizon

describe("Selective forgetting — let go of noise, keep signal", () => {
  it("fades a weak, old, stale, isolated claim and prunes it once it's below the floor", async () => {
    const v = vault();
    const s = v.addSource({ title: "s2", type: "primary" });
    await v.addClaim({ statement: "An isolated trivial aside.", sourceIds: [s.id], confidence: 0.13 });
    const before = v.counts().claims;
    const r = v.forget({ atMs: future() });
    expect(r.faded).toBeGreaterThanOrEqual(1);
    expect(r.forgotten).toBe(1); // 0.13 * 0.85 ≈ 0.11 < 0.12 floor, and it's an island
    expect(v.counts().claims).toBe(before - 1);
  });

  it("never forgets a strong claim, even when old and stale", async () => {
    const v = vault();
    const s = v.addSource({ title: "s2", type: "primary" });
    await v.addClaim({ statement: "A well-established island fact.", sourceIds: [s.id], confidence: 0.85 });
    const r = v.forget({ atMs: future() });
    expect(r.faded).toBe(0);
    expect(r.forgotten).toBe(0);
    expect(v.counts().claims).toBe(1);
  });

  it("never forgets recent claims (nothing young is touched)", async () => {
    const v = vault();
    const s = v.addSource({ title: "s2", type: "primary" });
    await v.addClaim({ statement: "A brand-new weak island claim.", sourceIds: [s.id], confidence: 0.13 });
    const r = v.forget({ atMs: Date.now() + 1000 }); // "now" — younger than MIN_FORGET_AGE
    expect(r.faded).toBe(0);
    expect(r.forgotten).toBe(0);
  });

  it("never forgets a validated (graduated) claim", async () => {
    const v = vault();
    const s = v.addSource({ title: "s2", type: "primary" });
    await v.addClaim({ statement: "A validated island claim.", sourceIds: [s.id], confidence: 0.13, tier: "validated" });
    const r = v.forget({ atMs: future() });
    expect(r.faded).toBe(0);
    expect(v.counts().claims).toBe(1);
  });

  it("never forgets a claim protected as an understanding's evidence", async () => {
    const v = vault();
    const s = v.addSource({ title: "s2", type: "primary" });
    const c = await v.addClaim({ statement: "A weak island claim underpinning an understanding.", sourceIds: [s.id], confidence: 0.13 });
    const r = v.forget({ atMs: future(), protectedIds: new Set([c.id]) });
    expect(r.forgotten).toBe(0);
    expect(v.counts().claims).toBe(1);
  });

  it("fades but never prunes a claim connected to the rest of what he knows", async () => {
    const v = vault();
    const s = v.addSource({ title: "s2", type: "primary" });
    // Two claims sharing the 'alpha' bucket → a graph edge forms between them.
    await v.addClaim({ statement: "Alpha pathways matter here.", sourceIds: [s.id], confidence: 0.3 });
    await v.addClaim({ statement: "Alpha pathways also connect there.", sourceIds: [s.id], confidence: 0.13 });
    expect(v.counts().links).toBeGreaterThan(0); // precondition: they're connected
    const r = v.forget({ atMs: future() });
    expect(r.forgotten).toBe(0); // connected → never deleted, even below the floor
    expect(v.counts().claims).toBe(2);
    expect(r.faded).toBeGreaterThan(0); // it still fades (confidence calibration)
  });

  it("caps how much it deletes in a single pass", async () => {
    // Offline embedder → every claim is un-indexed and unlinked, i.e. a guaranteed island.
    const v = vault(offlineEmbedder());
    const s = v.addSource({ title: "s2", type: "primary" });
    for (let i = 0; i < 25; i++) {
      await v.addClaim({ statement: `Trivial unique aside number ${i}.`, sourceIds: [s.id], confidence: 0.1 });
    }
    const r = v.forget({ atMs: future(), maxPrune: 20 });
    expect(r.forgotten).toBe(20); // 25 prunable islands, capped at 20 — gentle, bounded
    expect(v.counts().claims).toBe(5); // the rest survive this pass
  });
});
