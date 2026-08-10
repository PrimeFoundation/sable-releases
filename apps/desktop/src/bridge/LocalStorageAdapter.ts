import type { StorageAdapter } from "@sable/core";

/**
 * Persists Sable's memory to the browser/Electron localStorage. Swappable for
 * a SQLite/file adapter in the main process later — core neither knows nor cares.
 */
export class LocalStorageAdapter implements StorageAdapter {
  constructor(private readonly namespace = "sable") {}

  private key(k: string): string {
    return `${this.namespace}:${k}`;
  }

  async get<T>(key: string): Promise<T | undefined> {
    const raw = localStorage.getItem(this.key(key));
    if (raw == null) return undefined;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return undefined;
    }
  }

  async set<T>(key: string, value: T): Promise<void> {
    localStorage.setItem(this.key(key), JSON.stringify(value));
  }

  async delete(key: string): Promise<void> {
    localStorage.removeItem(this.key(key));
  }

  async keys(prefix = ""): Promise<string[]> {
    const full = this.key(prefix);
    const out: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(full)) out.push(k.slice(this.namespace.length + 1));
    }
    return out;
  }
}
