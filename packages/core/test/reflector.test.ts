import { describe, it, expect } from "vitest";
import { MemorySystem } from "../src/memory/MemorySystem.js";
import { MemoryStorageAdapter } from "../src/infrastructure/storage/StorageAdapter.js";
import { MemoryReflector, parseFacts } from "../src/memory/MemoryReflector.js";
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

describe("parseFacts", () => {
  it("extracts a JSON array embedded in prose", () => {
    expect(parseFacts('Sure: ["User is named Alex", "Prefers dark mode"] done')).toEqual([
      "User is named Alex",
      "Prefers dark mode",
    ]);
  });
  it("returns [] on non-JSON or empty", () => {
    expect(parseFacts("no facts here")).toEqual([]);
    expect(parseFacts("[]")).toEqual([]);
  });
  it("drops non-strings and caps the count", () => {
    const arr = JSON.stringify([1, "keep", null, "keep2"]);
    expect(parseFacts(arr)).toEqual(["keep", "keep2"]);
  });
});

describe("MemoryReflector", () => {
  function harness(provider: ModelProvider) {
    const memory = new MemorySystem(new MemoryStorageAdapter());
    const events = new EventBus();
    const reflector = new MemoryReflector(() => provider, memory, events, new Logger([]));
    return { memory, events, reflector };
  }

  it("stores extracted facts and emits MEMORY_STORED", async () => {
    const { memory, events, reflector } = harness(
      stubProvider('["User is building an app called Sable", "User prefers local models"]'),
    );
    const stored: string[] = [];
    events.on("MEMORY_STORED", (e) => stored.push((e.payload as { fact: string }).fact));

    const learned = await reflector.reflect("I'm building Sable with local models", "Great.");
    expect(learned).toBe(2);
    expect(stored.length).toBe(2);
    expect(await memory.factCount()).toBe(2);
  });

  it("does not learn from the demo/mock provider", async () => {
    const { memory, reflector } = harness(stubProvider('["should be ignored"]', true));
    const learned = await reflector.reflect("hello", "hi");
    expect(learned).toBe(0);
    expect(await memory.factCount()).toBe(0);
  });

  it("dedupes facts across turns", async () => {
    const { memory, reflector } = harness(stubProvider('["User likes concise answers"]'));
    await reflector.reflect("be concise", "ok");
    await reflector.reflect("keep it short", "ok");
    expect(await memory.factCount()).toBe(1);
  });
});

describe("ContextManager memory injection", () => {
  it("weaves learned facts into the system prompt", async () => {
    const memory = new MemorySystem(new MemoryStorageAdapter());
    await memory.addFact("User is named Sam");
    await memory.setPref("userName", "Sam");
    const ctx = new ContextManager(memory, 40);
    const conv = await memory.create();
    const req = await ctx.build(conv.id);
    expect(req.system).toContain("Sam");
    expect(req.system).toContain("User is named Sam");
    expect(req.system).toContain("Sable");
  });

  it("always states the creator, independent of learned memory", async () => {
    const memory = new MemorySystem(new MemoryStorageAdapter());
    const ctx = new ContextManager(memory, 40, "Marcus Tarrell Stokes Jr");
    const conv = await memory.create();
    const req = await ctx.build(conv.id);
    expect(req.system).toContain("Marcus Tarrell Stokes Jr");
    expect(req.system).toMatch(/created by/i);
  });
});

describe("Memory correction", () => {
  it("forgets a specific fact and can be wiped", async () => {
    const memory = new MemorySystem(new MemoryStorageAdapter());
    await memory.addFact("User works as firefighter");
    await memory.addFact("User is a healthcare worker");
    expect(await memory.factCount()).toBe(2);

    expect(await memory.forgetFact("user is a healthcare worker")).toBe(true); // normalized match
    expect(await memory.factCount()).toBe(1);
    expect(await memory.forgetFact("nonexistent")).toBe(false);

    await memory.clearFacts();
    expect(await memory.factCount()).toBe(0);
  });
});
