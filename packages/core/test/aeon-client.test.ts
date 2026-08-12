import { describe, it, expect } from "vitest";
import type { EmbeddingProvider } from "../src/embeddings/EmbeddingProvider.js";
import type { ResearchNet } from "../src/research/ResearchRunner.js";
import { KnowledgeVault } from "../src/research/KnowledgeVault.js";
import { Aeon } from "../src/research/Aeon.js";
import { InProcessAeonClient } from "../src/research/AeonClient.js";

function embedder(): EmbeddingProvider {
  return { id: "e", async embed(t) { return t.map((s) => [s.length % 5, s.length % 3, s.length % 7].map((x) => x + 0.001)); } };
}
function net(): ResearchNet {
  return { async webSearch() { return []; }, async fetchUrl(u) { return { ok: true, title: u, text: "text" }; } };
}

describe("InProcessAeonClient — the single seam to Aeon's knowledge", () => {
  it("delegates resolve, lookup, and dispatch to the in-process Aeon", async () => {
    const v = new KnowledgeVault(embedder());
    const s = v.addSource({ title: "Src", type: "primary" });
    const claim = await v.addClaim({ statement: "The seam resolves live claims.", sourceIds: [s.id], confidence: 0.7 });
    const aeon = new Aeon({
      embedder: embedder(),
      net: net(),
      snapshot: {
        missions: [],
        vault: v.snapshot(),
        reports: [],
        understandings: [{ id: "u1", topic: "seams", summary: "how seams work", claimIds: [claim.id], confidence: 0.8, createdAt: 1, updatedAt: 5 }],
      },
    });
    const client = new InProcessAeonClient(aeon);

    // resolve
    expect(client.resolveClaim(claim.id)?.statement).toContain("seam");
    expect(client.resolveClaim(claim.id)?.version).toBe(1);
    expect(client.resolveUnderstanding("u1")?.version).toBe(5); // understanding version = updatedAt
    expect(client.resolveClaim("missing")).toBeUndefined();

    // lookup
    expect(client.matchUnderstandings("what about seams?").length).toBeGreaterThan(0);
    expect(Array.isArray(await client.queryVault("seam", 5))).toBe(true);

    // dispatch
    const before = aeon.pendingMissions();
    expect(client.hasQueued("A totally new question about X?")).toBe(false);
    client.dispatchResearch({ objective: "test", question: "A totally new question about X?", origin: "sable" });
    expect(aeon.pendingMissions()).toBe(before + 1);
    expect(client.hasQueued("A totally new question about X?")).toBe(true);
  });
});
