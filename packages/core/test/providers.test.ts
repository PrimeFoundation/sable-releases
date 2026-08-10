import { describe, it, expect } from "vitest";
import { MockProvider } from "../src/models/providers/MockProvider.js";
import { OpenAIProvider } from "../src/models/providers/OpenAIProvider.js";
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
    expect(r.list().length).toBe(4);
  });
});
