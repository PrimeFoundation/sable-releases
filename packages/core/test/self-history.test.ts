import { describe, it, expect } from "vitest";
import { SelfHistory } from "../src/self/SelfHistory.js";
import { SableCore } from "../src/SableCore.js";
import { MemoryStorageAdapter } from "../src/infrastructure/storage/StorageAdapter.js";

describe("SelfHistory — a mind's record of its own growth", () => {
  it("records events and lists them newest-first", () => {
    const h = new SelfHistory();
    h.record("aeon", "learned", "I came to understand quantum tunneling.", 100);
    h.record("sable", "milestone", "I came online.", 200);
    const list = h.list();
    expect(list).toHaveLength(2);
    expect(list[0]!.summary).toContain("online"); // newest first
    expect(h.list("aeon")).toHaveLength(1);
    expect(h.count()).toBe(2);
  });

  it("de-dupes an immediate exact repeat but keeps distinct entries", () => {
    const h = new SelfHistory();
    h.record("aeon", "learned", "I understood X.", 1000);
    h.record("aeon", "learned", "I understood X.", 1500); // within 60s window → skipped
    expect(h.count("aeon")).toBe(1);
    h.record("aeon", "learned", "I understood Y.", 2000);
    expect(h.count("aeon")).toBe(2);
  });

  it("tracks one-time milestones and survives snapshot/restore", () => {
    const h = new SelfHistory();
    h.record("sable", "milestone", "I came online and knew my creator.");
    expect(h.hasMilestone("sable", "I came online and knew my creator.")).toBe(true);
    expect(h.hasMilestone("aeon", "I came online and knew my creator.")).toBe(false);
    const restored = new SelfHistory(h.snapshot());
    expect(restored.count()).toBe(1);
    expect(restored.hasMilestone("sable", "I came online and knew my creator.")).toBe(true);
  });

  it("caps its length so it can't grow unbounded", () => {
    const h = new SelfHistory(undefined, 5);
    for (let i = 0; i < 20; i++) h.record("aeon", "learned", `fact ${i}`, i);
    expect(h.count()).toBe(5);
    expect(h.list()[0]!.summary).toBe("fact 19"); // kept the most recent
  });
});

describe("SableCore — self-history is wired + persisted", () => {
  it("exposes selfHistory and records owner-driven milestones", async () => {
    const sable = new SableCore({ storage: new MemoryStorageAdapter(), logSinks: [], autoDetectProvider: false });
    await sable.init();
    const ev = sable.recordSelfMilestone("aeon", "I resolved a contradiction in my knowledge.");
    expect(ev.agent).toBe("aeon");
    expect(sable.selfHistory("aeon").some((e) => e.summary.includes("contradiction"))).toBe(true);
    expect(sable.selfHistory().length).toBeGreaterThanOrEqual(1);
  });
});
