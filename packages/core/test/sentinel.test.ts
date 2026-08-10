import { describe, it, expect } from "vitest";
import { EventBus } from "../src/events/EventBus.js";
import { Sentinel, type DetectedIssue } from "../src/forge/Sentinel.js";
import type { CheckName, CheckResult } from "../src/forge/Forge.js";

function result(check: CheckName, ok: boolean): CheckResult {
  return { check, ok, exitCode: ok ? 0 : 1, output: ok ? "ok" : "FAIL: boom", timedOut: false, durationMs: 5 };
}

/** A runner whose per-check verdicts can be flipped between ticks. */
function runner(verdicts: Partial<Record<CheckName, boolean>>) {
  const state = { ...verdicts };
  const calls: CheckName[] = [];
  return {
    setState: (c: CheckName, ok: boolean) => (state[c] = ok),
    calls,
    async runCheck(check: CheckName) {
      calls.push(check);
      return result(check, state[check] ?? true);
    },
  };
}

describe("Sentinel — continuous self-monitoring", () => {
  it("does nothing while stopped", async () => {
    const r = runner({});
    const s = new Sentinel(r, new EventBus(), { checks: ["typecheck", "test"] });
    await s.tick();
    expect(r.calls).toEqual([]);
    expect(s.status().running).toBe(false);
  });

  it("rotates through the checks one per tick", async () => {
    const r = runner({ typecheck: true, test: true, build: true });
    const s = new Sentinel(r, new EventBus(), { checks: ["typecheck", "test", "build"] });
    s.setRunning(true);
    await s.tick();
    await s.tick();
    await s.tick();
    await s.tick(); // wraps back to the first
    expect(r.calls).toEqual(["typecheck", "test", "build", "typecheck"]);
  });

  it("reports healthy only when every last-known result is green", async () => {
    const r = runner({ typecheck: true, test: false });
    const s = new Sentinel(r, new EventBus(), { checks: ["typecheck", "test"] });
    s.setRunning(true);
    expect(s.status().healthy).toBeNull(); // nothing run yet
    await s.tick(); // typecheck ok
    expect(s.status().healthy).toBe(true);
    await s.tick(); // test fails
    expect(s.status().healthy).toBe(false);
  });

  it("detects a failure, records it, and emits SENTINEL_ISSUE", async () => {
    const r = runner({ test: false });
    const events = new EventBus();
    const seen: string[] = [];
    events.onAny((e) => seen.push(e.type));
    const s = new Sentinel(r, events, { checks: ["test"] });
    s.setRunning(true);
    await s.tick();
    expect(seen).toContain("SENTINEL_ISSUE");
    const st = s.status();
    expect(st.issues[0].check).toBe("test");
    expect(st.issues[0].output).toMatch(/FAIL/);
    expect(st.issues[0].isNew).toBe(true);
  });

  it("hands ONLY fresh regressions to onIssue (no repeat spam on a still-broken check)", async () => {
    const r = runner({ test: false });
    const handed: DetectedIssue[] = [];
    const s = new Sentinel(r, new EventBus(), { checks: ["test"], onIssue: (i) => void handed.push(i) });
    s.setRunning(true);
    await s.tick(); // first failure -> handed
    await s.tick(); // still broken -> NOT handed again
    await s.tick();
    expect(handed).toHaveLength(1);
    // But when it recovers and breaks again, that's a new regression.
    r.setState("test", true);
    await s.tick(); // green
    r.setState("test", false);
    await s.tick(); // broke again -> handed
    expect(handed).toHaveLength(2);
  });

  it("with a revision signal: idles after a full green sweep, re-sweeps on change", async () => {
    let rev = "r1";
    const r = { ...runner({ typecheck: true, test: true }), async revision() { return rev; } };
    const s = new Sentinel(r, new EventBus(), { checks: ["typecheck", "test"], idleHeartbeatEvery: 5 });
    s.setRunning(true);
    await s.tick(); // typecheck (r1)
    await s.tick(); // test (r1) → fully verified → idle
    expect(s.status().mode).toBe("idle");
    const afterSweep = r.calls.length;
    // Idle: the next few ticks run NO checks (heartbeat not yet due).
    await s.tick();
    await s.tick();
    await s.tick();
    expect(r.calls.length).toBe(afterSweep); // nothing ran while idle + unchanged
    // Code changes → back to active, re-verifies.
    rev = "r2";
    await s.tick();
    expect(s.status().mode).toBe("active");
    expect(r.calls.length).toBe(afterSweep + 1);
  });

  it("idle heartbeat eventually runs a check even with no change", async () => {
    const r = { ...runner({ typecheck: true, test: true }), async revision() { return "same"; } };
    const s = new Sentinel(r, new EventBus(), { checks: ["typecheck", "test"], idleHeartbeatEvery: 3 });
    s.setRunning(true);
    await s.tick();
    await s.tick(); // verified → idle
    const base = r.calls.length;
    await s.tick(); // idle 1 (skip)
    await s.tick(); // idle 2 (skip)
    await s.tick(); // heartbeat (run)
    expect(r.calls.length).toBe(base + 1);
  });

  it("skips overlapping ticks while a check is in flight", async () => {
    let release!: () => void;
    const gate = new Promise<void>((res) => (release = res));
    let calls = 0;
    const slow = {
      async runCheck(check: CheckName): Promise<CheckResult> {
        calls++;
        await gate;
        return result(check, true);
      },
    };
    const s = new Sentinel(slow, new EventBus(), { checks: ["test"] });
    s.setRunning(true);
    const first = s.tick(); // starts, awaits gate
    await s.tick(); // busy -> no-op
    await s.tick(); // busy -> no-op
    expect(calls).toBe(1);
    release();
    await first;
    await s.tick(); // now free
    expect(calls).toBe(2);
  });
});
