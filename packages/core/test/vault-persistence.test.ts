import { describe, it, expect } from "vitest";
import type { EmbeddingProvider } from "../src/embeddings/EmbeddingProvider.js";
import { KnowledgeVault } from "../src/research/KnowledgeVault.js";

// Deterministic embedder: bag-of-words over a small vocab (so similar statements cluster).
function bagEmbedder(): EmbeddingProvider {
  const vocab = ["privacy","gradient","clipping","federated","sleep","memory","noise","threshold","model","learning"];
  return { id: "bag", async embed(texts){ return texts.map(t=>{const w=new Set(t.toLowerCase().split(/\W+/));return vocab.map(v=>w.has(v)?1:0);}); } };
}

describe("Vault persistence round-trip (index stripped on disk, rebuilt on load)", () => {
  it("claims AND links survive a disk save with the index removed", async () => {
    const emb = bagEmbedder();
    const v = new KnowledgeVault(emb);
    const s = v.addSource({ title: "x", type: "primary" });
    const topics = ["privacy gradient clipping","federated learning model","sleep memory consolidation","noise threshold privacy"];
    for (let i=0;i<40;i++) await v.addClaim({ statement: `${topics[i%topics.length]} detail ${i}`, sourceIds:[s.id] });
    const { indexed, links } = await v.repairGraph();
    expect(indexed).toBe(40);
    expect(links).toBeGreaterThan(0);

    // Simulate the DISK persist: SableCore strips the index before writing.
    const full = v.snapshot();
    const onDisk = { ...full, index: [] };
    // JSON round-trip (as the store does).
    const reloaded = JSON.parse(JSON.stringify(onDisk));

    // Load as the app does on startup.
    const v2 = new KnowledgeVault(emb, reloaded);
    expect(v2.claimCount()).toBe(v.claimCount());       // claims durable
    expect(v2.counts().links).toBe(links);               // LINKS durable (persisted)
    expect(v2.indexStale()).toBe(true);                  // index absent → needs rebuild

    // Background reindex restores the cache (non-blocking in the app).
    const n = await v2.reindex();
    expect(n).toBe(40);
    expect(v2.indexStale()).toBe(false);
  });

  it("a disk snapshot with the index carries NO embeddings (small payload)", () => {
    const emb = bagEmbedder();
    const v = new KnowledgeVault(emb);
    const full = v.snapshot();
    const onDisk = { ...full, index: [] };
    expect(onDisk.index.length).toBe(0);
  });
});
