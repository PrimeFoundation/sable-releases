/**
 * The embedding seam. Turning text into meaning-vectors is what unlocks semantic
 * memory ("find what I meant, not what I typed") and document RAG ("answer from
 * my files"). Sable Core depends only on this interface; the actual model — a
 * local transformers.js embedder, an Ollama embedding model, or a cloud one —
 * plugs in behind it, exactly like ModelProvider.
 */
export interface EmbeddingProvider {
  /** A stable identifier for the embedder (model name). */
  readonly id: string;
  /** Vector dimensionality, if fixed/known. */
  readonly dimensions?: number;
  /**
   * Embed a batch of texts into vectors, one per input, in order. Batching is
   * on purpose — embedding is far cheaper amortized over a batch.
   */
  embed(texts: string[]): Promise<number[][]>;
}

/**
 * Cosine similarity of two vectors: 1 = identical direction (same meaning),
 * 0 = unrelated, -1 = opposite. The core metric for semantic search. Tolerant of
 * mismatched lengths (compares the shared prefix) and zero vectors (→ 0).
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    const x = a[i]!;
    const y = b[i]!;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}
