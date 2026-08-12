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

export class KnowledgeBase {
  private readonly index: SemanticIndex<ChunkRef>;
  private readonly docs = new Set<string>();

  private reranker?: Reranker;

  constructor(embedder: EmbeddingProvider, snapshot?: StoredVector<ChunkRef>[], reranker?: Reranker) {
    this.index = snapshot ? SemanticIndex.restore(embedder, snapshot) : new SemanticIndex(embedder);
    this.reranker = reranker;
    for (const v of snapshot ?? []) this.docs.add(v.payload.docId);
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
