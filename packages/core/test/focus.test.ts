import { describe, it, expect } from "vitest";
import type { EmbeddingProvider } from "../src/embeddings/EmbeddingProvider.js";
import type { ResearchNet } from "../src/research/ResearchRunner.js";
import { KnowledgeVault } from "../src/research/KnowledgeVault.js";
import { Aeon } from "../src/research/Aeon.js";

function idEmbedder(): EmbeddingProvider {
  return {
    id: "id",
    async embed(texts) {
      return texts.map((t) => {
        const n = t.toLowerCase().replace(/[^a-z0-9]/g, "").length;
        return [n % 7, n % 5, n % 3].map((x) => x + 0.001);
      });
    },
  };
}
function fakeNet(): ResearchNet {
  return {
    async webSearch() {
      return [];
    },
    async fetchUrl(url) {
      return { ok: true, title: url, text: "text" };
    },
  };
}
function aeon(): Aeon {
  const v = new KnowledgeVault(idEmbedder());
  return new Aeon({ embedder: idEmbedder(), net: fakeNet(), snapshot: { missions: [], vault: v.snapshot(), reports: [] } });
}

describe("Aeon's train of thought (focus / attention)", () => {
  it("holds a topic, and a weaker competing pull does not distract him", () => {
    const a = aeon();
    a.noteFocus("wasm linear memory"); // intensity 2
    expect(a.currentFocus()?.topic).toBe("wasm linear memory");
    a.noteFocus("something unrelated", 1); // weaker → ignored
    expect(a.currentFocus()?.topic).toBe("wasm linear memory");
    // Reinforcing the same thread deepens it (caps at FOCUS_CAP=5).
    a.noteFocus("wasm linear memory");
    a.noteFocus("wasm linear memory");
    expect(a.currentFocus()!.intensity).toBe(5);
  });

  it("a stronger pull wins; attention shifts", () => {
    const a = aeon();
    a.noteFocus("topic A"); // 2
    a.noteFocus("topic B", 3); // stronger → wins
    expect(a.currentFocus()?.topic).toBe("topic B");
  });

  it("attention decays each tick and eventually clears", () => {
    const a = aeon();
    a.noteFocus("fading thread"); // intensity 2
    a.tickFocus(); // 1
    expect(a.currentFocus()?.topic).toBe("fading thread");
    a.tickFocus(); // 0 → cleared
    expect(a.currentFocus()).toBeUndefined();
  });

  it("stays on the thread: dispatches a deepening mission for the current focus, deduped", () => {
    const a = aeon();
    a.noteFocus("quantum error correction");
    const before = a.pendingMissions();
    const m = a.enqueueFocusFollowup();
    expect(m).toBeDefined();
    expect(m?.origin).toBe("aeon");
    expect(m?.question.toLowerCase()).toContain("quantum error correction");
    expect(a.pendingMissions()).toBe(before + 1);
    // Same focus → no duplicate deepening mission.
    expect(a.enqueueFocusFollowup()).toBeUndefined();
  });

  it("no focus → nothing to deepen", () => {
    const a = aeon();
    expect(a.enqueueFocusFollowup()).toBeUndefined();
  });

  it("persists the current focus across a snapshot round-trip", () => {
    const a = aeon();
    a.noteFocus("persisted thread");
    const revived = new Aeon({ embedder: idEmbedder(), net: fakeNet(), snapshot: a.snapshot() });
    expect(revived.currentFocus()?.topic).toBe("persisted thread");
  });
});
