import { describe, it, expect } from "vitest";
import { MemorySystem } from "../src/memory/MemorySystem.js";
import { MemoryStorageAdapter } from "../src/infrastructure/storage/StorageAdapter.js";

function mem() {
  return new MemorySystem(new MemoryStorageAdapter());
}

describe("MemorySystem", () => {
  it("creates, lists and retrieves conversations", async () => {
    const m = mem();
    const c = await m.create();
    expect((await m.list()).map((x) => x.id)).toContain(c.id);
    expect(await m.get(c.id)).toBeDefined();
  });

  it("appends messages and derives a title from the first user message", async () => {
    const m = mem();
    const c = await m.create();
    await m.append({
      id: "m1",
      conversationId: c.id,
      role: "user",
      content: "Explain the Sable architecture please",
      createdAt: 1,
    });
    const updated = await m.get(c.id);
    expect(updated?.messageCount).toBe(1);
    expect(updated?.title).toMatch(/Sable architecture/);
  });

  it("returns a bounded working-memory window", async () => {
    const m = mem();
    const c = await m.create();
    for (let i = 0; i < 10; i++) {
      await m.append({ id: `m${i}`, conversationId: c.id, role: "user", content: `msg ${i}`, createdAt: i });
    }
    const recent = await m.recent(c.id, 3);
    expect(recent.length).toBe(3);
    expect(recent[2]?.content).toBe("msg 9");
  });

  it("stores and reads preferences with a fallback", async () => {
    const m = mem();
    expect(await m.getPref("theme", "sable-dark")).toBe("sable-dark");
    await m.setPref("theme", "custom");
    expect(await m.getPref("theme", "sable-dark")).toBe("custom");
  });

  it("never forgets on its own — memory is unbounded", async () => {
    const m = mem();
    for (let i = 0; i < 600; i++) await m.addMemory(`fact number ${i}`, { category: "fact" });
    expect(await m.memoryCount()).toBe(600); // no cap, no trimming
  });

  it("stores categorized memories and lists them newest-first", async () => {
    const m = mem();
    await m.addMemory("User is named Marcus", { category: "identity" });
    await m.addMemory("Prefers concise answers", { category: "preference" });
    expect(await m.addMemory("User is named Marcus", { category: "identity" })).toBe(false); // dedup
    const entries = await m.listMemories();
    expect(entries.length).toBe(2);
    expect(entries[0]?.text).toBe("Prefers concise answers");
    expect(entries[0]?.category).toBe("preference");
  });

  it("deletes conversations and reports stats", async () => {
    const m = mem();
    const c = await m.create();
    await m.append({ id: "x", conversationId: c.id, role: "user", content: "hi", createdAt: 1 });
    let stats = await m.stats();
    expect(stats.conversations).toBe(1);
    expect(stats.messages).toBe(1);
    await m.delete(c.id);
    stats = await m.stats();
    expect(stats.conversations).toBe(0);
  });
});
