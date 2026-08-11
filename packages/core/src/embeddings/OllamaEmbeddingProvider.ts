import type { EmbeddingProvider } from "./EmbeddingProvider.js";

/** Minimal fetch shape so core stays lib-agnostic and the provider is testable. */
export type FetchLike = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: unknown },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface OllamaEmbeddingOptions {
  baseUrl?: string;
  model?: string;
  /** Injectable for tests / to route through a privileged bridge. */
  fetchImpl?: FetchLike;
}

/**
 * Embeddings from a local Ollama model (default `nomic-embed-text`). Reuses the
 * same on-device runtime that already serves Sable's chat model — private, free,
 * offline. Requires the embedding model to be pulled (`ollama pull
 * nomic-embed-text`); if it isn't, embed() throws and the caller falls back to
 * non-semantic ranking, so this stays an optional enhancement.
 */
export class OllamaEmbeddingProvider implements EmbeddingProvider {
  readonly id: string;
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly fetchImpl: FetchLike;

  constructor(opts: OllamaEmbeddingOptions = {}) {
    this.model = opts.model ?? "nomic-embed-text";
    this.baseUrl = (opts.baseUrl ?? "http://localhost:11434").replace(/\/$/, "");
    this.id = `ollama:${this.model}`;
    this.fetchImpl = opts.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const res = await this.fetchImpl(`${this.baseUrl}/api/embed`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: this.model, input: texts }),
    });
    if (!res.ok) throw new Error(`Ollama embed failed (${res.status}) — is "${this.model}" pulled?`);
    const data = (await res.json()) as { embeddings?: number[][]; embedding?: number[] };
    if (Array.isArray(data.embeddings)) return data.embeddings;
    if (Array.isArray(data.embedding)) return [data.embedding]; // older single-input shape
    throw new Error("Ollama embed: unexpected response shape");
  }
}
