import { describe, it, expect } from "vitest";
import { SableCore } from "../src/SableCore.js";
import { MemoryStorageAdapter } from "../src/infrastructure/storage/StorageAdapter.js";
import type { SableEventType } from "@sable/shared";

function fresh() {
  return new SableCore({
    storage: new MemoryStorageAdapter(),
    logSinks: [],
    autoDetectProvider: false,
  });
}

describe("SableCore orchestration", () => {
  it("boots in demo state with the mock provider", async () => {
    const sable = fresh();
    await sable.init();
    const status = await sable.systemStatus();
    expect(status.core.online).toBe(true);
    expect(status.core.state).toBe("demo");
    expect(status.model.demo).toBe(true);
    expect(status.tools.registered).toBeGreaterThanOrEqual(1);
    expect(status.agents.registered).toBe(3);
  });

  it("runs a full turn and persists both messages", async () => {
    const sable = fresh();
    await sable.init();
    const conv = await sable.createConversation();
    const reply = await sable.sendMessage(conv.id, "hello sable");
    expect(reply.role).toBe("assistant");
    expect(reply.content.length).toBeGreaterThan(0);
    expect(reply.metadata?.demo).toBe(true);

    const messages = await sable.getMessages(conv.id);
    expect(messages.length).toBe(2);
    expect(messages[0]?.role).toBe("user");
    expect(messages[1]?.role).toBe("assistant");
  });

  it("emits the expected event sequence for a turn", async () => {
    const sable = fresh();
    await sable.init();
    const seen: SableEventType[] = [];
    sable.events.onAny((e) => seen.push(e.type));
    const conv = await sable.createConversation();
    await sable.sendMessage(conv.id, "what is your status?");
    expect(seen).toContain("USER_MESSAGE");
    expect(seen).toContain("MODEL_REQUEST");
    expect(seen).toContain("MODEL_RESPONSE");
    expect(seen).toContain("AGENT_STARTED");
    expect(seen).toContain("AGENT_COMPLETED");
    // Tool invocation is now model-driven (see toolcalling.test.ts); the demo
    // provider answers directly, so no tool events are expected here.
  });

  it("stays alive and returns a graceful error when the provider fails", async () => {
    const sable = fresh();
    await sable.init();
    // Switch to a real provider with no key → provider throws internally.
    sable.setProvider("openai");
    const conv = await sable.createConversation();
    const reply = await sable.sendMessage(conv.id, "hello");
    expect(reply.metadata?.error).toBe(true);
    expect(reply.content).toMatch(/still running/i); // friendly, categorized, no stack trace
    expect(reply.metadata?.errorCategory).toBeTruthy();
    // Core is still responsive afterward.
    const status = await sable.systemStatus();
    expect(status.core.online).toBe(true);
    expect(status.core.state).toBe("offline");
  });

  it("switches back to demo cleanly", async () => {
    const sable = fresh();
    await sable.init();
    sable.setProvider("openai");
    sable.setProvider("mock");
    const status = await sable.systemStatus();
    expect(status.core.state).toBe("demo");
  });
});
