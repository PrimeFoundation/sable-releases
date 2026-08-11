import { describe, it, expect } from "vitest";
import { EventBus } from "../src/events/EventBus.js";
import { Metrics } from "../src/infrastructure/Metrics.js";

describe("Metrics", () => {
  it("tallies turns, latency, tool reliability, errors, and self-changes", () => {
    const events = new EventBus();
    let t = 1000;
    const m = new Metrics(events, () => t);

    events.emit("USER_MESSAGE", { text: "hi" });
    events.emit("MODEL_RESPONSE", { latencyMs: 200 });
    events.emit("USER_MESSAGE", { text: "again" });
    events.emit("MODEL_RESPONSE", { latencyMs: 400 });
    events.emit("TOOL_COMPLETED", {});
    events.emit("TOOL_COMPLETED", {});
    events.emit("TOOL_FAILED", {});
    events.emit("ERROR", {});
    events.emit("MEMORY_STORED", {});
    events.emit("SELF_MOD_APPLIED", {});
    events.emit("DEPLOY_APPLIED", {});

    t = 6000; // 5s later
    const s = m.snapshot();
    expect(s.turns).toBe(2);
    expect(s.modelResponses).toBe(2);
    expect(s.avgLatencyMs).toBe(300);
    expect(s.toolCalls).toBe(3);
    expect(s.toolFailures).toBe(1);
    expect(s.toolSuccessRate).toBeCloseTo(2 / 3);
    expect(s.errors).toBe(1);
    expect(s.factsLearned).toBe(1);
    expect(s.selfChanges).toBe(2);
    expect(s.uptimeMs).toBe(5000);
  });

  it("reports a clean baseline before anything happens", () => {
    const m = new Metrics(new EventBus(), () => 0);
    const s = m.snapshot();
    expect(s.turns).toBe(0);
    expect(s.avgLatencyMs).toBe(0);
    expect(s.toolSuccessRate).toBe(1); // no failures when nothing has run
  });
});
