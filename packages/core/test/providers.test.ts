import { describe, it, expect, vi, afterEach } from "vitest";
import { MockProvider } from "../src/models/providers/MockProvider.js";
import { OpenAIProvider } from "../src/models/providers/OpenAIProvider.js";
import { OllamaProvider } from "../src/models/providers/OllamaProvider.js";
import { ProviderRegistry } from "../src/models/ProviderRegistry.js";
import { ProviderNotReadyError } from "../src/models/ModelProvider.js";

describe("MockProvider", () => {
  it("is always ready and flagged as demo", () => {
    const p = new MockProvider();
    expect(p.isReady()).toBe(true);
    expect(p.info.demo).toBe(true);
    expect(p.status()).toBe("ready");
  });

  it("produces a deterministic, non-empty response", async () => {
    const p = new MockProvider();
    const req = { messages: [{ role: "user" as const, content: "hello there" }] };
    const a = await p.complete(req);
    const b = await p.complete(req);
    expect(a.content.length).toBeGreaterThan(0);
    expect(a.content).toBe(b.content);
    expect(a.provider).toBe("mock");
  });

  it("streams the same text it would complete with", async () => {
    const p = new MockProvider();
    const req = { messages: [{ role: "user" as const, content: "stream test" }] };
    let streamed = "";
    for await (const chunk of p.stream(req)) streamed += chunk.delta;
    const full = await p.complete(req);
    expect(streamed).toBe(full.content);
  });
});

describe("Real providers (unconfigured)", () => {
  it("report unconfigured and refuse to run without a key", async () => {
    const p = new OpenAIProvider();
    expect(p.isReady()).toBe(false);
    expect(p.status()).toBe("unconfigured");
    await expect(
      p.complete({ messages: [{ role: "user", content: "hi" }] }),
    ).rejects.toBeInstanceOf(ProviderNotReadyError);
  });
});

describe("ProviderRegistry", () => {
  it("defaults to mock and can switch providers", () => {
    const r = new ProviderRegistry();
    expect(r.active().info.id).toBe("mock");
    r.setActive("openai");
    expect(r.active().info.id).toBe("openai");
    expect(r.list().length).toBe(5);
  });

  it("includes the ollama local provider", () => {
    const r = new ProviderRegistry();
    expect(r.get("ollama")?.info.id).toBe("ollama");
    expect(r.get("ollama")?.info.demo).toBe(false);
  });
});

describe("OllamaProvider", () => {
  afterEach(() => vi.unstubAllGlobals());

  function ndjsonBody(lines: object[]): ReadableStream<Uint8Array> {
    const text = lines.map((l) => JSON.stringify(l)).join("\n") + "\n";
    return new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode(text));
        c.close();
      },
    });
  }

  it("reports healthy only when the configured model is installed", async () => {
    const p = new OllamaProvider();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ models: [{ name: "qwen2.5:7b" }] }), { status: 200 })),
    );
    const health = await p.checkHealth();
    expect(health.up).toBe(true);
    expect(health.hasModel).toBe(true);
    expect(p.isReady()).toBe(true);
  });

  it("marks itself unhealthy when the server is unreachable", async () => {
    const p = new OllamaProvider();
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    }));
    const health = await p.checkHealth();
    expect(health.up).toBe(false);
    expect(p.isReady()).toBe(false);
    expect(p.status()).toBe("error");
  });

  it("streams tokens by parsing the NDJSON response", async () => {
    const p = new OllamaProvider();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          ndjsonBody([
            { message: { content: "Hello" }, done: false },
            { message: { content: " Sable" }, done: false },
            { message: { content: "" }, done: true, model: "qwen2.5:7b" },
          ]),
          { status: 200 },
        ),
      ),
    );
    let text = "";
    let finalModel = "";
    for await (const chunk of p.stream({ messages: [{ role: "user", content: "hi" }] })) {
      text += chunk.delta;
      if (chunk.done) finalModel = chunk.model ?? "";
    }
    expect(text).toBe("Hello Sable");
    expect(finalModel).toBe("qwen2.5:7b");
  });

  it("completes a non-streaming request", async () => {
    const p = new OllamaProvider();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({ message: { content: "done" }, eval_count: 3, prompt_eval_count: 5 }),
          { status: 200 },
        ),
      ),
    );
    const res = await p.complete({ messages: [{ role: "user", content: "hi" }] });
    expect(res.content).toBe("done");
    expect(res.provider).toBe("ollama");
    expect(res.usage?.completionTokens).toBe(3);
  });
});
