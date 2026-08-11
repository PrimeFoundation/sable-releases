import { cosineSimilarity } from "./EmbeddingProvider.js";

/**
 * A small in-memory vector store with cosine top-k search. Deliberately simple
 * and exact (brute-force over all vectors) — correct for the thousands-of-items
 * scale a personal AI has, and swappable for an ANN index later without changing
 * callers. Serializable so an index can persist across sessions.
 */
export interface StoredVector<T> {
  id: string;
  vector: number[];
  payload: T;
}

export interface VectorHit<T> {
  id: string;
  score: number;
  payload: T;
}

export class VectorStore<T> {
  private readonly items = new Map<string, StoredVector<T>>();

  add(id: string, vector: number[], payload: T): void {
    this.items.set(id, { id, vector, payload });
  }

  remove(id: string): boolean {
    return this.items.delete(id);
  }

  has(id: string): boolean {
    return this.items.has(id);
  }

  get(id: string): StoredVector<T> | undefined {
    return this.items.get(id);
  }

  size(): number {
    return this.items.size;
  }

  clear(): void {
    this.items.clear();
  }

  all(): StoredVector<T>[] {
    return [...this.items.values()];
  }

  /**
   * Return the `topK` items most similar to `query`, highest score first, above
   * `minScore` (cosine). Ties break on insertion order (Map iteration).
   */
  search(query: number[], topK = 5, minScore = -Infinity): VectorHit<T>[] {
    const hits: VectorHit<T>[] = [];
    for (const item of this.items.values()) {
      const score = cosineSimilarity(query, item.vector);
      if (score >= minScore) hits.push({ id: item.id, score, payload: item.payload });
    }
    hits.sort((a, b) => b.score - a.score);
    return topK >= 0 ? hits.slice(0, topK) : hits;
  }

  toJSON(): StoredVector<T>[] {
    return this.all();
  }

  static fromJSON<T>(data: StoredVector<T>[]): VectorStore<T> {
    const store = new VectorStore<T>();
    for (const it of data ?? []) store.add(it.id, it.vector, it.payload);
    return store;
  }
}
