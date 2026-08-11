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
  try {
    const raw = fs.readFileSync(storeFile(), "utf8");
    cache = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    // Missing or unreadable file → start empty. Never throw: a broken store must
    // not brick startup.
    cache = {};
  }
  return cache;
}

function persist(): void {
  const file = storeFile();
  const tmp = `${file}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(cache ?? {}), "utf8");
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
