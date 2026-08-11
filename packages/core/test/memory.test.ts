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

  it("reinforces exact and near-duplicate facts instead of duplicating", async () => {
    const m = mem();
    expect(await m.addMemory("Marcus loves cheeseburgers")).toBe(true);
    // near-duplicate (word-bounded containment) → reinforce, not add
    expect(await m.addMemory("loves cheeseburgers")).toBe(false);
    // exact → reinforce
    expect(await m.addMemory("Marcus loves cheeseburgers")).toBe(false);
    const entries = await m.listMemories();
    expect(entries.length).toBe(1);
    expect(entries[0]?.strength).toBe(3); // observed three times
    expect(entries[0]?.text).toBe("Marcus loves cheeseburgers"); // kept the longer phrasing
  });

  it("does not over-merge distinct facts that merely share a prefix", async () => {
    const m = mem();
    for (let i = 0; i < 50; i++) await m.addMemory(`reminder number ${i}`);
    expect(await m.memoryCount()).toBe(50); // "…1" must not swallow "…10"
  });

  it("ranks recall by confidence — a reinforced fact beats a newer weak one", async () => {
    const m = mem();
    await m.addMemory("Marcus is allergic to peanuts"); // will be reinforced
    await m.addMemory("Marcus is allergic to peanuts"); // strength 2
    await m.addMemory("Marcus is allergic to peanuts"); // strength 3
    await m.addMemory("Mentioned the weather once"); // newer, weak
    const top = await m.listMemoryTexts({ limit: 1 });
    expect(top[0]).toBe("Marcus is allergic to peanuts"); // confidence beats recency
  });

  it("episodic memories fade faster than durable facts in recall", async () => {
    const m = mem();
    // Seed two memories with the same age but different kinds by writing storage
    // directly (bypassing addMemory's fresh timestamp).
    const old = Date.now() - 40 * 86_400_000; // 40 days ago
    await (m as unknown as { storage: { set: (k: string, v: unknown) => Promise<void> } }).storage.set("ltm:facts", [
      { id: "ev", text: "went to the gym", category: "event", visibility: "private", profileId: "owner", createdAt: old, source: "reflection", lastSeenAt: old, strength: 1 },
      { id: "fa", text: "is a vegetarian", category: "preference", visibility: "private", profileId: "owner", createdAt: old, source: "reflection", lastSeenAt: old, strength: 1 },
    ]);
    const texts = await m.listMemoryTexts();
    expect(texts[0]).toBe("is a vegetarian"); // durable fact outranks the stale event
  });

  it("supersedes a belief when a contradicting fact arrives", async () => {
    const m = mem();
    await m.addMemory("Marcus likes coffee");
    expect(await m.addMemory("Marcus no longer likes coffee")).toBe(true); // a new belief, not a dup
    const active = await m.listMemories();
    expect(active.length).toBe(1); // the old belief is superseded, not shown
    expect(active[0]?.text).toBe("Marcus no longer likes coffee");
    // recall reflects the current belief only
    expect(await m.listMemoryTexts()).toEqual(["Marcus no longer likes coffee"]);
  });

  it("does not treat same-polarity facts as contradictions", async () => {
    const m = mem();
    await m.addMemory("Marcus likes coffee");
    await m.addMemory("Marcus likes tea");
    expect((await m.listMemories()).length).toBe(2); // both kept
  });

  it("records provenance (source) on new memories", async () => {
    const m = mem();
    await m.addMemory("Prefers dark mode", { source: "reflection", sourceRef: "conv_1" });
    const e = (await m.listMemories())[0];
    expect(e?.source).toBe("reflection");
    expect(e?.sourceRef).toBe("conv_1");
    expect(e?.strength).toBe(1);
  });

  it("semantic recall returns the most relevant memory when an embedder is set", async () => {
    const m = mem();
    // A bag-of-words fake embedder: shared words → similar vectors.
    const vocab = ["diet", "cheeseburgers", "burgers", "javascript", "code"];
    m.setEmbedder({
      id: "fake",
      async embed(texts) {
        return texts.map((t) => {
          const w = new Set(t.toLowerCase().split(/\W+/));
          return vocab.map((v) => (w.has(v) ? 1 : 0));
        });
      },
    });
    await m.addMemory("Marcus rants about cheeseburgers and burgers");
    await m.addMemory("Marcus writes javascript code");
    const hits = await m.searchMemories("what did I say about burgers", { limit: 1 });
    expect(hits[0]?.text).toMatch(/cheeseburgers/);
  });

  it("searchMemories falls back to confidence ranking without an embedder", async () => {
    const m = mem();
    await m.addMemory("Fact A");
    await m.addMemory("Fact A"); // reinforced → higher confidence
    await m.addMemory("Fact B");
    const hits = await m.searchMemories("anything", { limit: 1 });
    expect(hits[0]?.text).toBe("Fact A");
  });

  it("searches conversations by message content, newest match first, with a snippet", async () => {
    const m = mem();
    const a = await m.create();
    await m.append({ id: "a1", conversationId: a.id, role: "user", content: "Let's plan the cheeseburger festival logistics", createdAt: 100 });
    const b = await m.create();
    await m.append({ id: "b1", conversationId: b.id, role: "user", content: "Discussing typescript generics", createdAt: 200 });
    await m.append({ id: "b2", conversationId: b.id, role: "assistant", content: "Here is more about cheeseburger toppings", createdAt: 300 });

    const hits = await m.searchConversations("cheeseburger");
    expect(hits.length).toBe(2);
    expect(hits[0]?.conversationId).toBe(b.id); // most recent match first (t=300)
    expect(hits[0]?.snippet).toMatch(/cheeseburger/i);
    expect(await m.searchConversations("nonexistent")).toEqual([]);
    expect(await m.searchConversations("  ")).toEqual([]);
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
