import { describe, it, expect } from "vitest";
import type { EmbeddingProvider } from "../src/embeddings/EmbeddingProvider.js";
import { KnowledgeVault } from "../src/research/KnowledgeVault.js";

function embedder(): EmbeddingProvider {
  return { id: "e", async embed(t) { return t.map(() => [1, 0, 0]); } };
}

describe("Claim versioning (reference-holders detect revisions with one compare)", () => {
  it("starts at 1 and bumps on every mutation", async () => {
    const v = new KnowledgeVault(embedder());
    const s = v.addSource({ title: "s", type: "primary" });
    const c = await v.addClaim({ statement: "A claim about caching.", sourceIds: [s.id], confidence: 0.6 });
    expect(c.version).toBe(1);

    v.touchVerified(c.id); // re-verified
    expect(v.getClaim(c.id)!.version).toBe(2);

    v.setTier(c.id, "trusted"); // graduated
    expect(v.getClaim(c.id)!.version).toBe(3);

    // A far-future forgetting pass fades it (weak + stale + old) → another revision.
    const weak = await v.addClaim({ statement: "An isolated weak aside here.", sourceIds: [s.id], confidence: 0.2 });
    const before = weak.version;
    v.forget({ atMs: Date.now() + 400 * 24 * 60 * 60 * 1000 });
    expect(v.getClaim(weak.id)?.version ?? 99).toBeGreaterThan(before);
  });

  it("resolveClaim returns live, provenance-bearing data (what a reference reads)", async () => {
    const v = new KnowledgeVault(embedder());
    const s = v.addSource({ title: "Primary source", type: "primary" });
    const c = await v.addClaim({ statement: "Rust enforces ownership at compile time.", sourceIds: [s.id], confidence: 0.7 });
    const r = v.resolveClaim(c.id)!;
    expect(r.statement).toContain("ownership");
    expect(r.version).toBe(1);
    expect(r.confidence).toBe(0.7);
    expect(r.sources[0]!.title).toBe("Primary source");
    expect(v.resolveClaim("missing")).toBeUndefined();
  });

  it("backfills version=1 for claims restored from a pre-versioning snapshot", async () => {
    const v = new KnowledgeVault(embedder());
    const s = v.addSource({ title: "s", type: "primary" });
    await v.addClaim({ statement: "A restored claim here.", sourceIds: [s.id] });
    const snap = v.snapshot();
    // Simulate an old snapshot where claims had no version field.
    for (const c of snap.claims) delete (c as { version?: number }).version;
    const restored = new KnowledgeVault(embedder(), snap);
    const id = snap.claims[0]!.id;
    expect(restored.getClaim(id)!.version).toBe(1);
  });
});
