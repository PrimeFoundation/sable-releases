import { describe, it, expect } from "vitest";
import { SableCore } from "../src/SableCore.js";
import { ContextManager } from "../src/context/ContextManager.js";
import { MemorySystem } from "../src/memory/MemorySystem.js";
import { MemoryStorageAdapter } from "../src/infrastructure/storage/StorageAdapter.js";
import type { Message } from "@sable/shared";

function msg(conversationId: string, role: Message["role"], content: string, createdAt: number): Message {
  return { id: `${role}-${createdAt}`, conversationId, role, content, createdAt } as Message;
}

describe('"new topic" hard-reset of working context', () => {
  it("drops messages before the boundary from the built context", async () => {
    const memory = new MemorySystem(new MemoryStorageAdapter());
    const conv = "c1";
    await memory.append(msg(conv, "user", "tell me about the blocked research", 1000));
    await memory.append(msg(conv, "assistant", "some research was blocked earlier", 1001));
    await memory.append(msg(conv, "user", "what's the weather like on Mars?", 5000));

    const boundary: { id: string | undefined } = { id: undefined };
    const ctx = new ContextManager(memory, 50, () => "Marcus", undefined, undefined, () => boundary.id);

    // No boundary → the whole thread is in context.
    let req = await ctx.build(conv);
    expect(req.messages.map((m) => m.content).join(" ")).toContain("blocked");

    // New topic anchored on the assistant reply → only the Mars message survives; the
    // blocked-research aside can no longer resurface.
    boundary.id = "assistant-1001";
    req = await ctx.build(conv);
    const joined = req.messages.map((m) => m.content).join(" ");
    expect(joined).toContain("Mars");
    expect(joined).not.toContain("blocked");
  });

  it("detects a spoken/typed 'new topic' and forgets the former thread", async () => {
    const sable = new SableCore({ storage: new MemoryStorageAdapter(), logSinks: [], autoDetectProvider: false });
    await sable.init();
    const conv = await sable.createConversation();
    await sable.sendMessage(conv.id, "tell me about quantum tunneling");
    // The stub provider replies; now the owner resets.
    await sable.sendMessage(conv.id, "new topic, let's talk about gardening");
    const built = await (sable as unknown as { context: ContextManager }).context.build(conv.id);
    const joined = built.messages.map((m) => m.content).join(" ").toLowerCase();
    expect(joined).toContain("gardening");
    expect(joined).not.toContain("tunneling");
  });

  it("recognizes intent variants but leaves 'branch off' carrying context", async () => {
    const sable = new SableCore({ storage: new MemoryStorageAdapter(), logSinks: [], autoDetectProvider: false });
    await sable.init();
    const det = (t: string) => (sable as unknown as { detectTopicReset: (s: string) => { reset: boolean } }).detectTopicReset(t);
    expect(det("new topic").reset).toBe(true);
    expect(det("Let's start a fresh conversation").reset).toBe(true);
    expect(det("change the subject").reset).toBe(true);
    expect(det("forget all that").reset).toBe(true);
    // Soft fork keeps context — must NOT reset.
    expect(det("branch off into something related").reset).toBe(false);
    expect(det("what is a new topic in machine learning?").reset).toBe(false);
  });
});
