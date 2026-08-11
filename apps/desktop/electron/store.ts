import { app } from "electron";
import fs from "node:fs";
import path from "node:path";

/**
 * A persistent, origin-independent key/value store living in the OS user-data
 * directory (e.g. %APPDATA%/Sable/sable-store.json on Windows).
 *
 * Why this exists: the renderer's localStorage is keyed by ORIGIN. In dev the
 * origin is http://localhost:<port>, and if the port ever drifts the app loses
 * everything stored under the old origin — including the owner's cryptographic
 * identity, which made Sable "forget who owns it." A packaged build has yet
 * another origin (file://). Anything that must outlive a port change or survive
 * the dev→packaged transition — first and foremost the owner identity — belongs
 * HERE, in a real file the main process owns, not in per-origin web storage.
 *
 * The store is loaded once into memory and written back atomically (temp file +
 * rename) on every mutation, so a crash mid-write can't corrupt it.
 */

let cache: Record<string, unknown> | null = null;
let filePath: string | null = null;

function storeFile(): string {
  if (!filePath) filePath = path.join(app.getPath("userData"), "sable-store.json");
  return filePath;
}

function load(): Record<string, unknown> {
  if (cache) return cache;
  const file = storeFile();
  const parse = (p: string): Record<string, unknown> | null => {
    try {
      const v = JSON.parse(fs.readFileSync(p, "utf8"));
      return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  };
  // Prefer the main file; if it's missing/corrupt, recover from the backup rather
  // than losing the owner's identity + Vault. Never throw: a broken store must not
  // brick startup.
  const main = parse(file);
  if (main) {
    cache = main;
    return cache;
  }
  if (fs.existsSync(file)) {
    // The main file exists but is corrupt — preserve it for forensics, don't reuse.
    try {
      fs.renameSync(file, `${file}.corrupt`);
      console.error("[sable] store corrupt — preserved as .corrupt, recovering from backup");
    } catch {
      /* ignore */
    }
  }
  const backup = parse(`${file}.bak`);
  cache = backup ?? {};
  return cache;
}

function persist(): void {
  const file = storeFile();
  const tmp = `${file}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(cache ?? {}), "utf8");
    // Keep the last good file as a backup BEFORE replacing it, so a crash or a bad
    // write can always be rolled back to the previous good state.
    try {
      if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`);
    } catch {
      /* backup is best-effort */
    }
    fs.renameSync(tmp, file); // atomic on the same volume
  } catch (e) {
    console.error("[sable] persistent store write failed", e);
  }
}

export function storeGet(key: string): unknown {
  const v = load()[key];
  return v === undefined ? null : v; // null crosses IPC cleanly; undefined does not
}

export function storeSet(key: string, value: unknown): void {
  load()[key] = value;
  persist();
}

export function storeDelete(key: string): void {
  const c = load();
  if (key in c) {
    delete c[key];
    persist();
  }
}

export function storeKeys(prefix = ""): string[] {
  return Object.keys(load()).filter((k) => k.startsWith(prefix));
}

/** Absolute path to the store file — surfaced to the UI so the owner can see where identity lives. */
export function storePath(): string {
  return storeFile();
}
