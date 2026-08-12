import { describe, it, expect } from "vitest";
import type { EmbeddingProvider } from "../src/embeddings/EmbeddingProvider.js";
import { KnowledgeVault } from "../src/research/KnowledgeVault.js";
import { Aeon } from "../src/research/Aeon.js";
import { SableCore } from "../src/SableCore.js";
import { MemoryStorageAdapter } from "../src/infrastructure/storage/StorageAdapter.js";

function idEmbedder(): EmbeddingProvider {
  return {
    id: "id",
    async embed(texts) {
      return texts.map((t) => [t.length % 5, t.length % 3, t.length % 7].map((x) => x + 0.001));
    },
  };
}

describe("Belief graduation (validated → trusted → integrated)", () => {
  it("KnowledgeVault.setTier elevates belief; autonomous research can't (clamp), the owner can", async () => {
    const v = new KnowledgeVault(idEmbedder());
    const s = v.addSource({ title: "s", type: "primary" });
    // Even if research CLAIMS 'trusted', it's clamped to 'validated'.
    const c = await v.addClaim({ statement: "A researched fact about caching.", sourceIds: [s.id], tier: "trusted" });
    expect(c.tier).toBe("validated");
    // The owner path elevates it explicitly.
    expect(v.setTier(c.id, "trusted")?.tier).toBe("trusted");
    expect(v.getClaim(c.id)!.tier).toBe("trusted");
    expect(v.setTier("nope", "trusted")).toBeUndefined();
    expect(v.claimsAtTier("trusted")).toHaveLength(1);
    expect(v.claimsAtTier("integrated")).toHaveLength(0);
  });

  it("Aeon.promoteUnderstanding graduates every claim behind an understanding", async () => {
    const v = new KnowledgeVault(idEmbedder());
    const s = v.addSource({ title: "s", type: "primary" });
    const a = await v.addClaim({ statement: "First supporting claim here.", sourceIds: [s.id] });
    const b = await v.addClaim({ statement: "Second supporting claim here.", sourceIds: [s.id] });
    const aeon = new Aeon({
      embedder: idEmbedder(),
      snapshot: {
        missions: [],
        vault: v.snapshot(),
        reports: [],
        understandings: [{ id: "und-1", topic: "caching", summary: "how caching works", claimIds: [a.id, b.id], confidence: 0.7, createdAt: 1, updatedAt: 1 }],
      },
    });
    expect(aeon.promoteClaim("missing", "trusted")).toBe(false);
    expect(aeon.promoteUnderstanding("und-1", "integrated")).toBe(2);
    expect(aeon.claimsAtTier("integrated").map((c) => c.id).sort()).toEqual([a.id, b.id].sort());
    expect(aeon.promoteUnderstanding("no-such-understanding", "trusted")).toBe(0);
  });
});

describe("SableCore belief graduation is owner-gated", () => {
  it("denies gracefully when Aeon is unavailable (no embedder)", async () => {
    const sable = new SableCore({ storage: new MemoryStorageAdapter(), logSinks: [], autoDetectProvider: false });
    await sable.init();
    expect(sable.promoteBelief("any", "trusted")).toBe(false);
    expect(sable.promoteUnderstanding("any", "integrated")).toBe(0);
    expect(sable.trustedKnowledge()).toHaveLength(0);
  });

  it("owner promotion is wired to Aeon (unknown claim → false, no crash)", async () => {
    const sable = new SableCore({ storage: new MemoryStorageAdapter(), embedder: idEmbedder(), logSinks: [], autoDetectProvider: false });
    await sable.init();
    // Default active profile is the owner; a bogus id still returns false via Aeon.
    expect(sable.promoteBelief("bogus-claim", "trusted")).toBe(false);
    expect(sable.trustedKnowledge()).toHaveLength(0);
  });
});
