/** Small, dependency-free helpers usable in any JS runtime. */

let counter = 0;

/**
 * Generates a reasonably-unique id. Uses crypto.randomUUID when available
 * (browser, Node, Electron) and falls back to a time+counter scheme.
 */
export function createId(prefix = "id"): string {
  const g = globalThis as { crypto?: { randomUUID?: () => string } };
  if (g.crypto?.randomUUID) return `${prefix}_${g.crypto.randomUUID()}`;
  counter = (counter + 1) % 1_000_000;
  return `${prefix}_${Date.now().toString(36)}_${counter.toString(36)}`;
}

export function now(): number {
  return Date.now();
}

/** Derive a short conversation title from its first user message. */
export function deriveTitle(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "New Conversation";
  return clean.length > 42 ? `${clean.slice(0, 42)}…` : clean;
}

/** Redacts values whose keys look secret, for safe logging. */
const SECRET_KEY = /(api[-_]?key|token|secret|password|authorization)/i;
export function redact<T>(value: T): T {
  if (value == null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(redact) as unknown as T;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = SECRET_KEY.test(k) ? "[redacted]" : redact(v);
  }
  return out as T;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
