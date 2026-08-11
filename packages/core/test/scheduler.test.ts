import { describe, it, expect } from "vitest";
import { Scheduler, computeNextRun } from "../src/tasks/Scheduler.js";

const T0 = new Date("2026-01-01T08:00:00").getTime();

describe("computeNextRun", () => {
  it("once returns the target time", () => {
    expect(computeNextRun({ kind: "once", at: T0 + 5000 }, T0)).toBe(T0 + 5000);
  });
  it("interval adds the period (floored at 1s)", () => {
    expect(computeNextRun({ kind: "interval", everyMs: 60_000 }, T0)).toBe(T0 + 60_000);
  });
  it("daily picks today if the time is still ahead, else tomorrow", () => {
    const laterToday = computeNextRun({ kind: "daily", hour: 9, minute: 0 }, T0); // 08:00 → 09:00 today
    expect(laterToday).toBe(new Date("2026-01-01T09:00:00").getTime());
    const tomorrow = computeNextRun({ kind: "daily", hour: 7, minute: 0 }, T0); // 08:00 → 07:00 next day
    expect(tomorrow).toBe(new Date("2026-01-02T07:00:00").getTime());
  });
});

describe("Scheduler", () => {
  it("adds tasks and detects the due ones", () => {
    const s = new Scheduler(T0);
    s.add("soon", "brief me", { kind: "once", at: T0 + 1000 }, T0);
    s.add("later", "do x", { kind: "once", at: T0 + 100_000 }, T0);
    expect(s.due(T0).length).toBe(0);
    expect(s.due(T0 + 2000).map((t) => t.label)).toEqual(["soon"]);
  });

  it("one-shot tasks disable after firing; recurring reschedule", () => {
    const s = new Scheduler(T0);
    const once = s.add("once", "p", { kind: "once", at: T0 + 1000 }, T0);
    const every = s.add("every", "p", { kind: "interval", everyMs: 10_000 }, T0);

    s.markFired(once.id, T0 + 1000);
    s.markFired(every.id, T0 + 10_000);

    const onceT = s.list().find((t) => t.id === once.id)!;
    const everyT = s.list().find((t) => t.id === every.id)!;
    expect(onceT.enabled).toBe(false);
    expect(onceT.lastRun).toBe(T0 + 1000);
    expect(everyT.enabled).toBe(true);
    expect(everyT.nextRun).toBe(T0 + 20_000);
  });

  it("enable/disable gates due detection; remove works; snapshot round-trips", () => {
    const s = new Scheduler(T0);
    const t = s.add("x", "p", { kind: "interval", everyMs: 5000 }, T0);
    s.setEnabled(t.id, false);
    expect(s.due(T0 + 999_999).length).toBe(0);
    const restored = new Scheduler(T0, s.snapshot());
    expect(restored.list().length).toBe(1);
    s.remove(t.id);
    expect(s.list().length).toBe(0);
  });
});
