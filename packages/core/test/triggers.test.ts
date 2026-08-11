import { describe, it, expect } from "vitest";
import { TriggerRegistry, isTriggerable } from "../src/tasks/TriggerRegistry.js";

describe("TriggerRegistry", () => {
  it("only whitelists safe, non-looping event types", () => {
    expect(isTriggerable("SENTINEL_ISSUE")).toBe(true);
    expect(isTriggerable("USER_MESSAGE")).toBe(false); // would loop
    expect(isTriggerable("MODEL_RESPONSE")).toBe(false);
  });

  it("fires matching triggers and respects the substring filter", () => {
    const r = new TriggerRegistry();
    r.add("any issue", "SENTINEL_ISSUE", "Something broke");
    r.add("build only", "SENTINEL_ISSUE", "Build broke", { contains: "build" });
    const forTest = r.matching("SENTINEL_ISSUE", "test failed", 1000);
    expect(forTest.map((t) => t.label)).toEqual(["any issue"]); // "build only" filtered out
    const forBuild = r.matching("SENTINEL_ISSUE", "build failed", 200_000);
    expect(forBuild.map((t) => t.label).sort()).toEqual(["any issue", "build only"]);
  });

  it("honors per-trigger cooldown", () => {
    const r = new TriggerRegistry();
    r.add("noisy", "ERROR", "err", { cooldownMs: 10_000 });
    expect(r.matching("ERROR", "x", 1000).length).toBe(1);
    expect(r.matching("ERROR", "x", 5000).length).toBe(0); // within cooldown
    expect(r.matching("ERROR", "x", 12_000).length).toBe(1); // cooldown elapsed
  });

  it("does not fire the wrong event type, disabled, or removed triggers", () => {
    const r = new TriggerRegistry();
    const t = r.add("x", "DEPLOY_APPLIED", "deployed");
    expect(r.matching("ERROR", "x", 1).length).toBe(0); // wrong type
    r.setEnabled(t.id, false);
    expect(r.matching("DEPLOY_APPLIED", "x", 1).length).toBe(0);
    r.setEnabled(t.id, true);
    r.remove(t.id);
    expect(r.matching("DEPLOY_APPLIED", "x", 2).length).toBe(0);
  });

  it("round-trips a snapshot", () => {
    const r = new TriggerRegistry();
    r.add("keep", "MEMORY_STORED", "learned something");
    const restored = new TriggerRegistry(r.snapshot());
    expect(restored.list().length).toBe(1);
  });
});
