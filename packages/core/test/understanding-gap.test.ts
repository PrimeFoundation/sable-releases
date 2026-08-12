import { describe, it, expect } from "vitest";
import type { EmbeddingProvider } from "../src/embeddings/EmbeddingProvider.js";
import type { ResearchNet } from "../src/research/ResearchRunner.js";
import { KnowledgeVault } from "../src/research/KnowledgeVault.js";
import { Aeon, type Understanding } from "../src/research/Aeon.js";

function idEmbedder(): EmbeddingProvider {
  return { id: "id", async embed(t) { return t.map((s) => [s.length % 5, s.length % 3, s.length % 7].map((x) => x + 0.001)); } };
}
function fakeNet(): ResearchNet {
  return { async webSearch() { return []; }, async fetchUrl(u) { return { ok: true, title: u, text: "text" }; } };
}
function und(topic: string, confidence: number): Understanding {
  return { id: `u-${topic}`, topic, summary: `summary of ${topic}`, claimIds: [], confidence, createdAt: 1, updatedAt: 1 };
}
function aeonWith(understandings: Understanding[]): Aeon {
  const v = new KnowledgeVault(idEmbedder());
  return new Aeon({ embedder: idEmbedder(), net: fakeNet(), snapshot: { missions: [], vault: v.snapshot(), reports: [], understandings } });
}

describe("Aeon's drive to shore up weak understanding (metacognition)", () => {
  it("dispatches research on his SHAKIEST understanding when it's below the bar", () => {
    const aeon = aeonWith([und("quantum computing", 0.8), und("protein folding", 0.3), und("cryptography", 0.45)]);
    const before = aeon.pendingMissions();
    const m = aeon.enqueueUnderstandingGap();
    expect(m).toBeDefined();
    expect(m?.origin).toBe("aeon");
    expect(m?.question.toLowerCase()).toContain("protein folding"); // the weakest (0.3), not the others
    expect(aeon.pendingMissions()).toBe(before + 1);
  });

  it("does not re-study the same weak topic twice (dedup), moving to the next weakest", () => {
    const aeon = aeonWith([und("protein folding", 0.3), und("cryptography", 0.45)]);
    expect(aeon.enqueueUnderstandingGap()?.question.toLowerCase()).toContain("protein folding");
    // Second call skips the already-seeded topic and picks the next shaky one.
    expect(aeon.enqueueUnderstandingGap()?.question.toLowerCase()).toContain("cryptography");
    // Third: nothing shaky left.
    expect(aeon.enqueueUnderstandingGap()).toBeUndefined();
  });

  it("leaves solid understandings alone", () => {
    const aeon = aeonWith([und("quantum computing", 0.8), und("relativity", 0.65)]);
    expect(aeon.enqueueUnderstandingGap()).toBeUndefined();
  });

  it("no understandings → nothing to strengthen", () => {
    const aeon = aeonWith([]);
    expect(aeon.enqueueUnderstandingGap()).toBeUndefined();
  });
});
