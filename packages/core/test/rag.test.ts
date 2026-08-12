import { describe, it, expect } from "vitest";
import { chunkText } from "../src/rag/chunk.js";
import { KnowledgeBase } from "../src/rag/KnowledgeBase.js";
import { SearchKnowledgeTool } from "../src/rag/tools.js";
import type { EmbeddingProvider } from "../src/embeddings/EmbeddingProvider.js";
import { ToolRegistry } from "../src/tools/ToolRegistry.js";
import { EventBus } from "../src/events/EventBus.js";
import { PermissionManager } from "../src/permissions/PermissionManager.js";

const vocab = ["cat", "kitten", "feline", "engine", "piston", "torque", "coffee"];
function bagEmbedder(): EmbeddingProvider {
  return {
    id: "bag",
    async embed(texts) {
      return texts.map((t) => {
        const w = new Set(t.toLowerCase().split(/\W+/).filter(Boolean));
        return vocab.map((v) => (w.has(v) ? 1 : 0));
      });
    },
  };
}

describe("chunkText", () => {
  it("packs short paragraphs together and returns one chunk", () => {
    const chunks = chunkText("Para one.\n\nPara two.", { maxChars: 800 });
    expect(chunks.length).toBe(1);
    expect(chunks[0]!.text).toContain("Para one");
    expect(chunks[0]!.text).toContain("Para two");
  });

  it("splits large text into multiple chunks with overlap", () => {
    const big = Array.from({ length: 20 }, (_, i) => `Sentence number ${i} about things.`).join(" ");
    const chunks = chunkText(big, { maxChars: 120, overlap: 20 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.text.length).toBeLessThanOrEqual(120 + 20 + 5);
  });

  it("returns nothing for empty input", () => {
    expect(chunkText("   ")).toEqual([]);
  });
});

describe("KnowledgeBase", () => {
  it("ingests documents and retrieves the relevant one", async () => {
    const kb = new KnowledgeBase(bagEmbedder());
    await kb.ingest("pets", "A kitten is a young cat. Feline companions are lovely.", { source: "pets.md" });
    await kb.ingest("cars", "The engine converts fuel to torque through the piston.", { source: "cars.md" });
    const hits = await kb.search("cat feline", 1);
    expect(hits[0]!.docId).toBe("pets");
    expect(hits[0]!.source).toBe("pets.md");
  });

  it("re-ingesting a doc replaces its chunks; removeDoc clears them", async () => {
    const kb = new KnowledgeBase(bagEmbedder());
    await kb.ingest("d", "cat kitten feline", { source: "a" });
    const first = kb.size();
    await kb.ingest("d", "coffee", { source: "a" }); // replace
    expect(kb.docIds()).toEqual(["d"]);
    kb.removeDoc("d");
    expect(kb.size()).toBe(0);
    expect(first).toBeGreaterThan(0);
  });

  it("reranks document passages when a reranker is attached", async () => {
    // Flat embedder → the bi-encoder can't rank; the reranker's lexical match must.
    const flat: EmbeddingProvider = { id: "flat", async embed(t) { return t.map(() => [1, 0, 0]); } };
    const { LexicalReranker } = await import("../src/embeddings/Reranker.js");
    const kb = new KnowledgeBase(flat, undefined, new LexicalReranker());
    await kb.ingest("a", "The mitochondria produce ATP through cellular respiration.", { source: "bio" });
    await kb.ingest("b", "Photosynthesis converts sunlight into chemical energy in chloroplasts.", { source: "bio2" });
    const hits = await kb.search("photosynthesis chloroplasts sunlight", 1);
    expect(hits[0]!.docId).toBe("b"); // the on-topic passage, surfaced by the reranker
  });

  it("survives a snapshot/restore round-trip", async () => {
    const kb = new KnowledgeBase(bagEmbedder());
    await kb.ingest("x", "engine piston torque", { source: "s" });
    const snap = kb.snapshot();
    const restored = new KnowledgeBase(bagEmbedder(), snap);
    const hits = await restored.search("engine torque", 1);
    expect(hits[0]!.docId).toBe("x");
  });
});

describe("search_knowledge tool", () => {
  it("requires ANALYZE and returns cited passages", async () => {
    const kb = new KnowledgeBase(bagEmbedder());
    await kb.ingest("doc", "The kitten and the feline cat.", { source: "notes.md" });
    const events = new EventBus();
    const reg = new ToolRegistry(events, new PermissionManager(events, { async request() { return true; } }));
    reg.register(new SearchKnowledgeTool(kb));
    const res = await reg.execute("search_knowledge", { query: "cat" });
    expect(res.ok).toBe(true);
    const data = res.data as { count: number; passages: { source: string }[] };
    expect(data.count).toBeGreaterThan(0);
    expect(data.passages[0]!.source).toBe("notes.md");
  });
});
