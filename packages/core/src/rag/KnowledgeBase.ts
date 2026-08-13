import type { EmbeddingProvider } from "../embeddings/EmbeddingProvider.js";
import { SemanticIndex } from "../embeddings/SemanticIndex.js";
import type { StoredVector } from "../embeddings/VectorStore.js";
import { type Reranker, rerankByRelevance, RERANK_DEFAULTS } from "../embeddings/Reranker.js";
import { chunkText, type ChunkOptions } from "./chunk.js";

/**
 * A personal knowledge base: ingest the user's OWN documents, retrieve the
 * passages relevant to a question — grounding answers in their data, with
 * sources, entirely on-device. It's the SAME semantic engine as memory recall;
 * only the payload differs (a document chunk instead of a memory fact).
 */
export interface ChunkRef {
  docId: string;
  source?: string;
  chunkIndex: number;
  text: string;
}

export interface Passage {
  text: string;
  source?: string;
  docId: string;
  score: number;
}

const chunkId = (docId: string, i: number): string => `${docId}#${i}`;

/**
 * True when a restored snapshot's vectors came from a DIFFERENT embedder than the live one —
 * detected by the recorded model id (if we persisted which embedder produced it) or, failing
 * that, by a vector-dimension mismatch. Either way the stored vectors are meaningless under the
 * current model, so every chunk must be re-embedded. An empty/absent snapshot is never stale.
 */
function embedderChanged(embedder: EmbeddingProvider, snapshot: StoredVector<ChunkRef>[] | undefined, producedBy: string | undefined): boolean {
  if (!snapshot || snapshot.length === 0) return false;
  if (producedBy !== undefined && producedBy !== embedder.id) return true;
  const dim = snapshot[0]?.vector.length;
  return embedder.dimensions !== undefined && dim !== undefined && dim !== embedder.dimensions;
}

export class KnowledgeBase {
  private readonly index: SemanticIndex<ChunkRef>;
  private readonly docs = new Set<string>();

  private reranker?: Reranker;
  /**
   * True when the restored snapshot's vectors were produced by a DIFFERENT embedder than the
   * live one (by model id or vector dimension) — so its vectors are meaningless and every chunk
   * must be re-embedded before search returns anything sensible. Set at construction; cleared
   * once `reembedStaleChunks()` rebuilds the vectors. See `needsReembed()`.
   */
  private stale = false;

  /**
   * @param expectedEmbedderId  the id of the embedder that PRODUCED `snapshot` (persisted
   *   alongside it). When it differs from the live embedder's id — or the stored vectors'
   *   dimension differs — the snapshot's vectors are stale and the chunks are re-embedded
   *   (never dropped: unlike claims, a chunk's text lives ONLY in the index payload).
   */
  constructor(embedder: EmbeddingProvider, snapshot?: StoredVector<ChunkRef>[], reranker?: Reranker, expectedEmbedderId?: string) {
    this.index = snapshot ? SemanticIndex.restore(embedder, snapshot) : new SemanticIndex(embedder);
    this.reranker = reranker;
    for (const v of snapshot ?? []) this.docs.add(v.payload.docId);
    this.stale = embedderChanged(embedder, snapshot, expectedEmbedderId);
  }

  /** True when the restored index was embedded by a DIFFERENT embedder than the current one, so
   *  its vectors are stale and search would be meaningless until `reembedStaleChunks()` runs. */
  needsReembed(): boolean {
    return this.stale;
  }

  /**
   * Re-embed every restored chunk from its stored payload text with the CURRENT embedder — the
   * safe response to an embedder change. Discarding stale vectors (as the Vault does with claims)
   * would LOSE the documents here, because a chunk's text lives only in the index payload; so we
   * preserve every chunk and just refresh its vector. No-op (returns 0) unless the index was
   * restored stale. Returns the number of chunks re-embedded.
   */
  async reembedStaleChunks(): Promise<number> {
    if (!this.stale) return 0;
    const n = await this.index.reembedAll((p) => p.text);
    this.stale = false;
    return n;
  }

  /** Attach (or replace) the precision-stage reranker used by search(). */
  setReranker(reranker: Reranker | undefined): void {
    this.reranker = reranker;
  }

  /** Chunk, embed, and index a document. Re-ingesting a docId replaces it. */
  async ingest(docId: string, text: string, meta?: { source?: string } & ChunkOptions): Promise<number> {
    this.removeDoc(docId);
    const chunks = chunkText(text, { maxChars: meta?.maxChars, overlap: meta?.overlap });
    if (chunks.length === 0) return 0;
    await this.index.addMany(
      chunks.map((c) => ({
        id: chunkId(docId, c.index),
        text: c.text,
        payload: { docId, source: meta?.source, chunkIndex: c.index, text: c.text },
      })),
    );
    this.docs.add(docId);
    return chunks.length;
  }

  /** The passages most relevant to a query, best first. Two-stage when a reranker is set:
   *  a wider bi-encoder recall pass, then the reranker sharpens the top few. */
  async search(query: string, topK = 5, minScore = -Infinity): Promise<Passage[]> {
    const candidateK = this.reranker ? Math.max(topK, RERANK_DEFAULTS.candidates) : topK;
    const hits = await this.index.search(query, candidateK, minScore);
    let passages: Passage[] = hits.map((h) => ({ text: h.payload.text, source: h.payload.source, docId: h.payload.docId, score: h.score }));
    if (this.reranker && passages.length > 1) {
      passages = await rerankByRelevance(this.reranker, query, passages, (p) => p.text, (p) => p.score, (p, score) => ({ ...p, score }));
    }
    return passages.slice(0, topK);
  }

  removeDoc(docId: string): number {
    let removed = 0;
    for (const v of this.index.snapshot()) {
      if (v.payload.docId === docId && this.index.remove(v.id)) removed++;
    }
    this.docs.delete(docId);
    return removed;
  }

  docIds(): string[] {
    return [...this.docs];
  }
  size(): number {
    return this.index.size();
  }
  snapshot(): StoredVector<ChunkRef>[] {
    return this.index.snapshot();
  }
}
