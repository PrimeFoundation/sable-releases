import { describe, it, expect } from "vitest";
import { OllamaEmbeddingProvider, type FetchLike } from "../src/embeddings/OllamaEmbeddingProvider.js";
import { SemanticIndex } from "../src/embeddings/SemanticIndex.js";

function fakeFetch(handler: (url: string, body: unknown) => unknown): FetchLike {
  return async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : undefined;
    const payload = handler(url, body);
    return { ok: true, status: 200, json: async () => payload };
  };
}

describe("OllamaEmbeddingProvider", () => {
  it("posts the batch to /api/embed and returns the embeddings", async () => {
    let seen: { url: string; input: unknown } | undefined;
    const p = new OllamaEmbeddingProvider({
      model: "nomic-embed-text",
      fetchImpl: fakeFetch((url, body) => {
        seen = { url, input: (body as { input: unknown }).input };
        return { embeddings: [[1, 0], [0, 1]] };
      }),
    });
    const vectors = await p.embed(["a", "b"]);
    expect(vectors).toEqual([[1, 0], [0, 1]]);
    expect(seen?.url).toBe("http://localhost:11434/api/embed");
    expect(seen?.input).toEqual(["a", "b"]);
    expect(p.id).toBe("ollama:nomic-embed-text");
  });

  it("accepts the older single-embedding response shape", async () => {
    const p = new OllamaEmbeddingProvider({ fetchImpl: fakeFetch(() => ({ embedding: [0.5, 0.5] })) });
    expect(await p.embed(["x"])).toEqual([[0.5, 0.5]]);
  });

  it("throws a helpful error when the model isn't available", async () => {
    const p = new OllamaEmbeddingProvider({
      fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }),
    });
    await expect(p.embed(["x"])).rejects.toThrow(/pulled/);
  });

  it("drives the SemanticIndex end-to-end", async () => {
    const map: Record<string, number[]> = { dog: [1, 0, 0], cat: [0.9, 0.1, 0], car: [0, 0, 1] };
    const p = new OllamaEmbeddingProvider({
      fetchImpl: fakeFetch((_url, body) => ({
        embeddings: (body as { input: string[] }).input.map((t) => map[t] ?? [0, 0, 0]),
      })),
    });
    const idx = new SemanticIndex<string>(p);
    await idx.addMany([
      { id: "dog", text: "dog", payload: "animal" },
      { id: "car", text: "car", payload: "vehicle" },
    ]);
    const hits = await idx.search("cat", 1); // "cat" is close to "dog"
    expect(hits[0]!.payload).toBe("animal");
  });
});
