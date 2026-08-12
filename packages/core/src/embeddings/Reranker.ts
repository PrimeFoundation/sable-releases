/**
 * The RERANKER seam. Bi-encoder retrieval (embeddings) is fast and recall-oriented but
 * blunt: it ranks by whole-text similarity, so a merely on-topic passage can outrank the
 * one that actually answers the question. A reranker is the precision second stage —
 * given the query and a shortlist of candidates, it re-scores each one's relevance
 * directly, so the best few rise to the top.
 *
 * Sable Core depends only on this interface. A local cross-encoder (e.g. bge-reranker via
 * transformers.js) plugs in behind it exactly like ModelProvider/EmbeddingProvider; when
 * none is configured, the built-in LexicalReranker still sharpens ordering for free.
 */
export interface Reranker {
  /** A stable identifier (model name). */
  readonly id: string;
  /**
   * Relevance score in [0,1] for each document against the query, in input order.
   * Higher = more relevant. Batching is on purpose — reranking amortizes over a shortlist.
   */
  rerank(query: string, documents: string[]): Promise<number[]>;
}

/** Shared reranking defaults, so every two-stage retrieval paces the same way. */
export const RERANK_DEFAULTS = { candidates: 30, blend: 0.6, timeoutMs: 8_000 };

/**
 * Two-stage helper used by every retrieval path (the Vault, the document KnowledgeBase):
 * re-score `items` with the reranker and blend that with their (normalized) first-stage
 * score, returning them best-first. Bounded and FAIL-SAFE — on error, timeout, or a
 * shape mismatch it returns the input order untouched, so retrieval is never worse or
 * slower than stage one. Items with <2 entries are returned as-is (nothing to reorder).
 */
export async function rerankByRelevance<T>(
  reranker: Reranker,
  query: string,
  items: T[],
  getText: (t: T) => string,
  getScore: (t: T) => number,
  withScore: (t: T, score: number) => T,
  opts?: { blend?: number; timeoutMs?: number },
): Promise<T[]> {
  if (items.length < 2) return items;
  const blend = opts?.blend ?? RERANK_DEFAULTS.blend;
  const timeoutMs = opts?.timeoutMs ?? RERANK_DEFAULTS.timeoutMs;
  try {
    const scores = await Promise.race([
      reranker.rerank(query, items.map(getText)),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("rerank timeout")), timeoutMs)),
    ]);
    if (!Array.isArray(scores) || scores.length !== items.length) return items;
    const embs = items.map(getScore);
    const lo = Math.min(...embs);
    const hi = Math.max(...embs);
    const norm = (s: number) => (hi > lo ? (s - lo) / (hi - lo) : 1);
    return items
      .map((it, i) => withScore(it, blend * scores[i]! + (1 - blend) * norm(getScore(it))))
      .sort((a, b) => getScore(b) - getScore(a));
  } catch {
    return items; // fall back to first-stage order — never worse
  }
}

const STOP = new Set([
  "the", "a", "an", "of", "to", "in", "on", "for", "and", "or", "is", "are", "was", "were",
  "be", "been", "it", "its", "this", "that", "these", "those", "with", "as", "at", "by",
  "from", "how", "what", "why", "does", "do", "can", "which", "who", "when", "where",
]);

function terms(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
}

/**
 * A dependency-free reranker that scores candidates by IDF-weighted query-term coverage
 * over the shortlist — rare, discriminating query words count for more than common ones.
 * It's a genuine precision lift over pure embedding order (it rewards the passage that
 * actually contains what was asked) with zero model cost, and it's the graceful default
 * whenever a heavier cross-encoder isn't configured.
 */
export class LexicalReranker implements Reranker {
  readonly id = "lexical-idf";

  async rerank(query: string, documents: string[]): Promise<number[]> {
    const q = [...new Set(terms(query))];
    if (q.length === 0 || documents.length === 0) return documents.map(() => 0);
    const docTerms = documents.map((d) => new Set(terms(d)));
    // IDF over the candidate shortlist: a term in few candidates is more discriminating.
    const idf = new Map<string, number>();
    for (const t of q) {
      const df = docTerms.reduce((n, s) => n + (s.has(t) ? 1 : 0), 0);
      idf.set(t, Math.log((documents.length + 1) / (df + 0.5)));
    }
    const maxPossible = q.reduce((a, t) => a + Math.max(0, idf.get(t)!), 0) || 1;
    return docTerms.map((s) => {
      let score = 0;
      for (const t of q) if (s.has(t)) score += Math.max(0, idf.get(t)!);
      return Math.min(1, score / maxPossible);
    });
  }
}
