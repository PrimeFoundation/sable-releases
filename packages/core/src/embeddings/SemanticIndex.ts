import type { EmbeddingProvider } from "./EmbeddingProvider.js";
import { VectorStore, type VectorHit, type StoredVector } from "./VectorStore.js";

/**
 * A searchable index of text by MEANING. Give it an embedder and it handles the
 * rest: embed on add, embed the query on search, return the closest items. This
 * is the shared engine behind both semantic memory recall and document RAG — the
 * only difference between those two is what payload you store.
 */
export class SemanticIndex<T = unknown> {
  constructor(
    private readonly embedder: EmbeddingProvider,
    private readonly store: VectorStore<T> = new VectorStore<T>(),
  ) {}

  get embedderId(): string {
    return this.embedder.id;
  }

  size(): number {
    return this.store.size();
  }

  has(id: string): boolean {
    return this.store.has(id);
  }

  remove(id: string): boolean {
    return this.store.remove(id);
  }

  clear(): void {
    this.store.clear();
  }

  /** Embed and index one item. */
  async add(id: string, text: string, payload: T): Promise<void> {
    const [vector] = await this.embedder.embed([text]);
    if (vector) this.store.add(id, vector, payload);
  }

  /** Embed and index many items in a single batched call (far cheaper). */
  async addMany(items: Array<{ id: string; text: string; payload: T }>): Promise<void> {
    if (items.length === 0) return;
    const vectors = await this.embedder.embed(items.map((i) => i.text));
    items.forEach((item, i) => {
      const v = vectors[i];
      if (v) this.store.add(item.id, v, item.payload);
    });
  }

  /** The `topK` items whose meaning is closest to `query`, above `minScore`. */
  async search(query: string, topK = 5, minScore = -Infinity): Promise<VectorHit<T>[]> {
    const [q] = await this.embedder.embed([query]);
    if (!q) return [];
    return this.store.search(q, topK, minScore);
  }

  /**
   * Search using an already-indexed item's stored vector — NO re-embedding. Purely
   * in-memory cosine, so rebuilding thousands of graph edges is fast and never hits
   * the embedder. Returns [] if the id isn't indexed.
   */
  searchById(id: string, topK = 6, minScore = -Infinity): VectorHit<T>[] {
    const item = this.store.get(id);
    if (!item) return [];
    return this.store.search(item.vector, topK + 1, minScore).filter((h) => h.id !== id).slice(0, topK);
  }

  /**
   * Re-embed EVERY stored item in place with the current embedder, keeping ids and payloads.
   * This is the fix for an index restored from a snapshot a DIFFERENT embedder produced: the old
   * vectors are meaningless under the new model, but the payloads (and any text they carry) are
   * intact, so we rebuild the vectors instead of dropping the items. Text to embed comes from
   * each payload via `textOf`, so nothing external is needed. Batched so it's a few embed calls,
   * not thousands; each batch is isolated so one flaky embed can't abort the rest. Returns how
   * many items were successfully re-embedded.
   */
  async reembedAll(textOf: (payload: T) => string, batchSize = 100): Promise<number> {
    const items = this.store.all();
    let done = 0;
    for (let i = 0; i < items.length; i += batchSize) {
      const chunk = items.slice(i, i + batchSize);
      try {
        const vectors = await this.embedder.embed(chunk.map((it) => textOf(it.payload)));
        chunk.forEach((it, j) => {
          const v = vectors[j];
          if (v) {
            this.store.add(it.id, v, it.payload);
            done++;
          }
        });
      } catch {
        /* skip this batch; keep going so a transient embed failure doesn't abort the re-embed */
      }
    }
    return done;
  }

  /** Snapshot for persistence — pairs with `SemanticIndex.restore`. */
  snapshot(): StoredVector<T>[] {
    return this.store.toJSON();
  }

  /** Rebuild an index from a snapshot + a live embedder (no re-embedding). */
  static restore<T>(embedder: EmbeddingProvider, data: StoredVector<T>[]): SemanticIndex<T> {
    return new SemanticIndex<T>(embedder, VectorStore.fromJSON(data));
  }
}
