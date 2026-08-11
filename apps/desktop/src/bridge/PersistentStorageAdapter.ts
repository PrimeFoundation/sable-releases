import type { StorageAdapter } from "@sable/core";
import { LocalStorageAdapter } from "./LocalStorageAdapter";

/**
 * The durable persistence adapter. It prefers the main-process file store
 * (window.sableNative.store) — a single file in the OS user-data directory that
 * is INDEPENDENT of the renderer's origin. That is what finally makes ownership
 * "built in": the owner identity no longer lives in per-origin localStorage,
 * which evaporated whenever the dev port drifted or the app was packaged.
 *
 * If the native store is unavailable (e.g. running in a plain browser for a UI
 * test), it transparently falls back to localStorage, so nothing breaks.
 *
 * On first use with the native store present, it MIGRATES any pre-existing
 * localStorage data (including an already-established identity) into the file
 * store, so an owner who set things up before this change is carried over
 * seamlessly rather than being asked to re-establish.
 */
export class PersistentStorageAdapter implements StorageAdapter {
  private readonly native = globalThis.window?.sableNative?.store;
  private readonly fallback: LocalStorageAdapter;
  private migrated: Promise<void> | null = null;

  constructor(private readonly namespace = "sable") {
    this.fallback = new LocalStorageAdapter(namespace);
  }

  private key(k: string): string {
    return `${this.namespace}:${k}`;
  }

  /** One-time copy of legacy localStorage entries into the file store. */
  private ensureMigrated(): Promise<void> {
    if (!this.native) return Promise.resolve();
    if (!this.migrated) {
      this.migrated = (async () => {
        try {
          const prefix = `${this.namespace}:`;
          for (let i = 0; i < localStorage.length; i++) {
            const full = localStorage.key(i);
            if (!full || !full.startsWith(prefix)) continue;
            const existing = await this.native!.get(full);
            if (existing != null) continue; // already in the file store — don't clobber
            const raw = localStorage.getItem(full);
            if (raw == null) continue;
            try {
              await this.native!.set(full, JSON.parse(raw));
            } catch {
              /* skip unparseable legacy value */
            }
          }
        } catch {
          /* migration is best-effort; never block startup */
        }
      })();
    }
    return this.migrated;
  }

  async get<T>(key: string): Promise<T | undefined> {
    if (!this.native) return this.fallback.get<T>(key);
    await this.ensureMigrated();
    const v = await this.native.get<T>(this.key(key));
    return v == null ? undefined : v;
  }

  async set<T>(key: string, value: T): Promise<void> {
    if (!this.native) return this.fallback.set(key, value);
    await this.ensureMigrated();
    await this.native.set(this.key(key), value);
  }

  async delete(key: string): Promise<void> {
    if (!this.native) return this.fallback.delete(key);
    await this.ensureMigrated();
    await this.native.delete(this.key(key));
  }

  async keys(prefix = ""): Promise<string[]> {
    if (!this.native) return this.fallback.keys(prefix);
    await this.ensureMigrated();
    const full = this.key(prefix);
    const all = await this.native.keys(full);
    return all.map((k) => k.slice(this.namespace.length + 1));
  }
}
