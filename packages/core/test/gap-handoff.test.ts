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
        return ["quantum", "tunneling", "memory", "vector"].map((v) => (w.has(v) ? 1 : 0));
      });
    },
  };
}

async function freshWithAeon(): Promise<SableCore> {
  const sable = new SableCore({ storage: new MemoryStorageAdapter(), embedder: bagEmbedder(), logSinks: [], autoDetectProvider: false });
  await sable.init();
  return sable;
}

describe("Sable → Aeon gap-handoff (brother/sister interdependence)", () => {
  it("hands an unanswerable knowledge question to Aeon to research", async () => {
    const sable = await freshWithAeon();
    const conv = await sable.createConversation();
    const before = sable.autonomousResearchStatus()?.pending ?? 0;
    await sable.sendMessage(conv.id, "What is the mechanism of quantum tunneling?");
    await new Promise((r) => setTimeout(r, 100)); // let the background handoff settle
    const after = sable.autonomousResearchStatus()?.pending ?? 0;
    expect(after).toBeGreaterThan(before);
    // It's recorded in Sable's self-history as a notable moment.
    expect(sable.selfHistory("sable").some((e) => e.summary.toLowerCase().includes("asked aeon"))).toBe(true);
  });

  it("does NOT hand chit-chat or commands to Aeon", async () => {
    const sable = await freshWithAeon();
    const conv = await sable.createConversation();
    const before = sable.autonomousResearchStatus()?.pending ?? 0;
    await sable.sendMessage(conv.id, "hey, thanks!");
    await new Promise((r) => setTimeout(r, 100));
    expect(sable.autonomousResearchStatus()?.pending ?? 0).toBe(before);
  });

  it("does not re-ask the same gap twice (dedup)", async () => {
    const sable = await freshWithAeon();
    const conv = await sable.createConversation();
    await sable.sendMessage(conv.id, "What is the mechanism of quantum tunneling?");
    await new Promise((r) => setTimeout(r, 100));
    const afterFirst = sable.autonomousResearchStatus()?.pending ?? 0;
    await sable.sendMessage(conv.id, "What is the mechanism of quantum tunneling?");
    await new Promise((r) => setTimeout(r, 100));
    expect(sable.autonomousResearchStatus()?.pending ?? 0).toBe(afterFirst); // no duplicate
  }, 20_000);
});
