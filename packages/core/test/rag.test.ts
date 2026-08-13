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

// Same bag-of-words scheme, DIFFERENT id and a rotated component order — so a text embeds into a
// vector space misaligned with bagEmbedder's. Vectors from one are meaningless to the other, which
// is precisely the failure a swapped embedding model creates.
function bagEmbedderRot(): EmbeddingProvider {
  return {
    id: "bag-rot",
    async embed(texts) {
      return texts.map((t) => {
        const w = new Set(t.toLowerCase().split(/\W+/).filter(Boolean));
        const vec = vocab.map((v) => (w.has(v) ? 1 : 0));
        return vec.map((_, i) => vec[(i + 3) % vocab.length]!); // rotate → distinct space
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

  it("never emits an empty chunk when a paragraph sits right at the size budget", () => {
    // Regression: a first paragraph within 2 chars of maxChars used to flush an empty buffer,
    // producing a leading empty chunk (a dead, zero-vector entry once indexed).
    const nearMax = "x".repeat(100); // == maxChars, no blank lines, no sentence breaks
    const chunks = chunkText(`${nearMax}\n\nhello world there`, { maxChars: 100, overlap: 0 });
    expect(chunks.every((c) => c.text.length > 0)).toBe(true);
    expect(chunks[0]!.text).toContain("x"); // the big paragraph leads, not an empty chunk
    expect(chunks.map((c) => c.index)).toEqual(chunks.map((_, i) => i)); // contiguous indexes
  });

  it("never emits an empty chunk after an oversized paragraph resets the buffer", () => {
    // The oversized paragraph hard-splits and leaves buf empty; a following near-max paragraph
    // must not then flush that empty buffer into a chunk.
    const huge = "y".repeat(260); // > maxChars → hard-split
    const nearMax = "z".repeat(99);
    const chunks = chunkText(`${huge}\n\n${nearMax}`, { maxChars: 100, overlap: 0 });
    expect(chunks.every((c) => c.text.trim().length > 0)).toBe(true);
    expect(chunks.some((c) => c.text.includes("z"))).toBe(true); // the near-max paragraph survives
  });

  it("hard-splits a single oversized token into non-empty chunks within budget", () => {
    const chunks = chunkText("a".repeat(350), { maxChars: 100, overlap: 0 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.text.length).toBeGreaterThan(0);
      expect(c.text.length).toBeLessThanOrEqual(100);
    }
  });

  it("carries a tail of the previous chunk forward as overlap", () => {
    // maxChars has a 100 floor, so the paragraphs must together exceed 100 (but each stay under it)
    // to land in separate pieces and exercise the overlap prepend.
    const first = "The mitochondrion is the powerhouse of every living cell.";
    const second = "Chloroplasts conduct photosynthesis inside green plant leaves.";
    const [c0, c1] = chunkText(`${first}\n\n${second}`, { maxChars: 100, overlap: 15 });
    expect(c0!.text).toContain("mitochondrion");
    // c1 begins with the last 15 chars of the previous piece, then its own text.
    expect(c1!.text).toContain(first.slice(-15).trim());
    expect(c1!.text).toContain("Chloroplasts");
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

  it("does not flag re-embed when the embedder id matches", async () => {
    const kb = new KnowledgeBase(bagEmbedder());
    await kb.ingest("x", "engine piston torque", { source: "s" });
    // Same embedder id ("bag") that produced the snapshot → vectors are valid, nothing to redo.
    const restored = new KnowledgeBase(bagEmbedder(), kb.snapshot(), undefined, "bag");
    expect(restored.needsReembed()).toBe(false);
    expect(await restored.reembedStaleChunks()).toBe(0);
    const hits = await restored.search("engine torque", 1);
    expect(hits[0]!.docId).toBe("x");
  });

  it("re-embeds the chunks (never drops them) when the embedder changed", async () => {
    // Ingest under "bag", then restore under a DIFFERENT embedder whose vector space is misaligned
    // with bag's (rotated components) — exactly what swapping the embedding model does.
    const kb = new KnowledgeBase(bagEmbedder());
    await kb.ingest("pets", "A kitten is a young cat. Feline companions are lovely.", { source: "pets.md" });
    await kb.ingest("cars", "The engine converts fuel to torque through the piston.", { source: "cars.md" });
    const snap = kb.snapshot();
    const chunkCount = kb.size();

    const restored = new KnowledgeBase(bagEmbedderRot(), snap, undefined, "bag");
    expect(restored.needsReembed()).toBe(true);
    // Documents are preserved through the swap, not discarded — the chunk text lives in the payload.
    expect(restored.size()).toBe(chunkCount);
    expect(restored.docIds().sort()).toEqual(["cars", "pets"]);
    // Against the STALE (bag-space) vectors, an engine query is misaligned and mis-ranks.
    expect((await restored.search("engine torque", 1))[0]!.docId).toBe("pets");

    // Re-embed from the stored chunk text with the new embedder — every chunk refreshed.
    expect(await restored.reembedStaleChunks()).toBe(chunkCount);
    expect(restored.needsReembed()).toBe(false);
    // Retrieval now works under the new embedder, and no document was lost.
    expect((await restored.search("engine torque", 1))[0]!.docId).toBe("cars");
    expect((await restored.search("cat feline", 1))[0]!.docId).toBe("pets");
    expect(await restored.reembedStaleChunks()).toBe(0); // idempotent — already fresh
  });

  it("detects an embedder change by vector dimension when no id was recorded", async () => {
    const kb = new KnowledgeBase(bagEmbedder());
    await kb.ingest("x", "engine piston torque", { source: "s" });
    const snap = kb.snapshot(); // 7-dim vectors
    // A pre-embedderId snapshot (no expected id) restored under a 3-dim embedder → stale by size.
    const threeDim: EmbeddingProvider = { id: "three", dimensions: 3, async embed(t) { return t.map(() => [1, 0, 0]); } };
    const restored = new KnowledgeBase(threeDim, snap);
    expect(restored.needsReembed()).toBe(true);
    expect(await restored.reembedStaleChunks()).toBe(kb.size());
    expect(restored.needsReembed()).toBe(false);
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
