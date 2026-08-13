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
   * `minScore` (cosine). Ties break on insertion order (Map iteration). A negative
   * `topK` returns every matching item, ranked.
   *
   * For the common bounded case (small `topK`, many stored vectors) this keeps only a
   * min-heap of the best `topK` hits as it scans — O(n log k) time and O(k) space —
   * instead of materializing and fully sorting all n hits. The result is identical to
   * the old score-sort, tie-break included.
   */
  search(query: number[], topK = 5, minScore = -Infinity): VectorHit<T>[] {
    if (topK < 0) return this.rankAll(query, minScore); // "return everything, ranked" contract
    if (topK === 0) return [];

    // Min-heap of size ≤ topK. Its root is always the WEAKEST kept hit (lowest score; ties broken
    // toward the LATEST insertion), so a newcomer displaces the root only when strictly stronger —
    // which reproduces the old stable-sort tie-break (equal scores keep Map/insertion order) exactly.
    const heap: Ranked<T>[] = [];
    let seq = 0;
    for (const item of this.items.values()) {
      const score = cosineSimilarity(query, item.vector);
      const s = seq++;
      if (score < minScore) continue;
      if (heap.length < topK) {
        heap.push({ id: item.id, score, payload: item.payload, seq: s });
        siftUp(heap, heap.length - 1);
      } else if (score > heap[0]!.score) {
        // Strictly higher score than the weakest kept hit → evict the root, keep this one. Equal
        // scores never displace (a later insertion can't outrank an earlier one for the same score).
        heap[0] = { id: item.id, score, payload: item.payload, seq: s };
        siftDown(heap, 0);
      }
    }
    // The heap holds the winners unordered; emit them best-first (score desc, then insertion order).
    return heap
      .sort((a, b) => b.score - a.score || a.seq - b.seq)
      .map((h) => ({ id: h.id, score: h.score, payload: h.payload }));
  }

  /** Score every item and return all above `minScore`, ranked. Backs the negative-`topK` path. */
  private rankAll(query: number[], minScore: number): VectorHit<T>[] {
    const hits: VectorHit<T>[] = [];
    for (const item of this.items.values()) {
      const score = cosineSimilarity(query, item.vector);
      if (score >= minScore) hits.push({ id: item.id, score, payload: item.payload });
    }
    hits.sort((a, b) => b.score - a.score);
    return hits;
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

/** A hit tracked in the top-K heap; `seq` is scan position, used only to break score ties. */
interface Ranked<T> {
  id: string;
  score: number;
  payload: T;
  seq: number;
}

/**
 * Heap ordering for the bounded top-K scan: `a` sorts ABOVE `b` (nearer the root, first to be
 * evicted) when it's the weaker hit — lower score, or the same score but inserted LATER. Keeping
 * the latest-inserted of a tie at the root means earlier insertions survive, matching the old
 * stable descending sort's tie-break.
 */
function weaker<T>(a: Ranked<T>, b: Ranked<T>): boolean {
  return a.score < b.score || (a.score === b.score && a.seq > b.seq);
}

function siftUp<T>(h: Ranked<T>[], i: number): void {
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (!weaker(h[i]!, h[parent]!)) break;
    [h[i], h[parent]] = [h[parent]!, h[i]!];
    i = parent;
  }
}

function siftDown<T>(h: Ranked<T>[], i: number): void {
  const n = h.length;
  for (;;) {
    let min = i;
    const left = 2 * i + 1;
    const right = 2 * i + 2;
    if (left < n && weaker(h[left]!, h[min]!)) min = left;
    if (right < n && weaker(h[right]!, h[min]!)) min = right;
    if (min === i) break;
    [h[i], h[min]] = [h[min]!, h[i]!];
    i = min;
  }
}
