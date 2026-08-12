import { describe, it, expect } from "vitest";
import { MemorySystem } from "../src/memory/MemorySystem.js";
import { MemoryStorageAdapter } from "../src/infrastructure/storage/StorageAdapter.js";
import { MemoryReflector, parseEntries } from "../src/memory/MemoryReflector.js";
import { EventBus } from "../src/events/EventBus.js";
import { Logger } from "../src/logging/Logger.js";
import { ContextManager } from "../src/context/ContextManager.js";
import type { ModelProvider } from "../src/models/ModelProvider.js";
import type { ModelResponse } from "@sable/shared";

/** A stub provider that returns a fixed completion — stands in for a real model. */
function stubProvider(content: string, demo = false): ModelProvider {
  return {
    info: { id: "stub", label: "Stub", requiresApiKey: false, models: ["stub"], demo },
    configure() {},
    isReady: () => true,
    status: () => "ready",
    async complete(): Promise<ModelResponse> {
      return { content, provider: "stub", model: "stub", finishReason: "stop" };
    },
  };
}

describe("parseEntries", () => {
  it("extracts categorized objects", () => {
    const raw =
      'Sure: [{"category":"identity","text":"Named Alex","visibility":"public"},{"category":"preference","text":"Dark mode"}]';
    // Nothing is auto-public: a model "public" tag is downgraded to private.
    expect(parseEntries(raw)).toEqual([
      { category: "identity", text: "Named Alex", visibility: "private" },
      { category: "preference", text: "Dark mode", visibility: "private" },
    ]);
  });
  it("accepts bare strings as facts", () => {
    expect(parseEntries('["likes coffee"]')).toEqual([
      { category: "fact", text: "likes coffee", visibility: "private" },
    ]);
  });
  it("forces sensitive visibility for protected patterns", () => {
    const r = parseEntries('[{"category":"identity","text":"My home address is 5 Main St","visibility":"public"}]');
    expect(r[0]?.visibility).toBe("sensitive");
  });
  it("normalizes unknown categories to other and returns [] on junk", () => {
    expect(parseEntries('[{"category":"weird","text":"x"}]')).toEqual([
      { category: "other", text: "x", visibility: "private" },
    ]);
    expect(parseEntries("no json")).toEqual([]);
  });
});

describe("MemoryReflector", () => {
  function harness(provider: ModelProvider) {
    const memory = new MemorySystem(new MemoryStorageAdapter());
    const events = new EventBus();
    const reflector = new MemoryReflector(() => provider, memory, events, new Logger([]));
    return { memory, events, reflector };
  }

  it("stores categorized facts and emits MEMORY_STORED", async () => {
    const { memory, events, reflector } = harness(
      stubProvider('[{"category":"project","text":"building Sable"},{"category":"preference","text":"local models"}]'),
    );
    const stored: string[] = [];
    events.on("MEMORY_STORED", (e) => stored.push((e.payload as { fact: string }).fact));

    const learned = await reflector.reflect("I'm building Sable with local models", "Great.");
    expect(learned).toBe(2);
    expect(stored.length).toBe(2);
    expect(await memory.memoryCount()).toBe(2);
    expect((await memory.listMemories())[0]?.category).toBe("preference");
  });

  it("does not learn from the demo/mock provider", async () => {
    const { memory, reflector } = harness(stubProvider('["should be ignored"]', true));
    expect(await reflector.reflect("hello", "hi")).toBe(0);
    expect(await memory.memoryCount()).toBe(0);
  });

  it("dedupes across turns", async () => {
    const { memory, reflector } = harness(stubProvider('["User likes concise answers"]'));
    await reflector.reflect("be concise", "ok");
    await reflector.reflect("keep it short", "ok");
    expect(await memory.memoryCount()).toBe(1);
  });
});

describe("ContextManager memory injection", () => {
  it("weaves categorized memory into the system prompt", async () => {
    const memory = new MemorySystem(new MemoryStorageAdapter());
    await memory.addMemory("User is named Sam", { category: "identity" });
    await memory.setPref("userName", "Sam");
    const ctx = new ContextManager(memory, 40);
    const conv = await memory.create();
    const req = await ctx.build(conv.id);
    expect(req.system).toContain("Sam");
    expect(req.system).toContain("User is named Sam");
    expect(req.system).toMatch(/Identity:/);
  });

  it("always states the creator, independent of learned memory", async () => {
    const memory = new MemorySystem(new MemoryStorageAdapter());
    const ctx = new ContextManager(memory, 40, () => "Ada Lovelace");
    const conv = await memory.create();
    const req = await ctx.build(conv.id);
    expect(req.system).toContain("Ada Lovelace");
    // The prompt states the creator, and now also draws the line that Sable is NOT them.
    expect(req.system).toMatch(/creator|created you/i);
    expect(req.system).toMatch(/you are not ada lovelace/i);
  });
});

describe("Memory correction (owner-driven)", () => {
  it("forgets a specific memory and can be wiped", async () => {
    const memory = new MemorySystem(new MemoryStorageAdapter());
    await memory.addMemory("User works as firefighter", { category: "identity" });
    await memory.addMemory("User is a healthcare worker", { category: "identity" });
    expect(await memory.memoryCount()).toBe(2);

    expect(await memory.forgetMemory("user is a healthcare worker")).toBe(true);
    expect(await memory.memoryCount()).toBe(1);
    expect(await memory.forgetMemory("nonexistent")).toBe(false);

    await memory.clearMemories();
    expect(await memory.memoryCount()).toBe(0);
  });
});
