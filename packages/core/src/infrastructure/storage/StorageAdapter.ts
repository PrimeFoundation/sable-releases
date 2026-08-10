/**
 * The persistence seam. Core never talks to a database or the filesystem
 * directly — it talks to this. v0.1 ships an in-memory adapter (tests) and the
 * desktop shell supplies a localStorage-backed one. A SQLite/file adapter can
 * be added later without touching the memory or orchestration layers.
 */
export interface StorageAdapter {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
  keys(prefix?: string): Promise<string[]>;
}

/** Volatile adapter — perfect for tests and a stateless demo session. */
export class MemoryStorageAdapter implements StorageAdapter {
  private readonly store = new Map<string, unknown>();

  async get<T>(key: string): Promise<T | undefined> {
    return this.store.get(key) as T | undefined;
  }
  async set<T>(key: string, value: T): Promise<void> {
    this.store.set(key, value);
  }
  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }
  async keys(prefix = ""): Promise<string[]> {
    return [...this.store.keys()].filter((k) => k.startsWith(prefix));
  }
}
