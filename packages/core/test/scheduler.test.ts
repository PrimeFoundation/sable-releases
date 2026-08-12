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
  it("weekly picks the next matching weekday", () => {
    // 2026-01-01 is a Thursday (day 4). "Every Sunday (0) at 9am" → 2026-01-04.
    const sun = computeNextRun({ kind: "weekly", day: 0, hour: 9, minute: 0 }, T0);
    expect(sun).toBe(new Date("2026-01-04T09:00:00").getTime());
    // Same weekday but earlier time → next week, not the same day already passed.
    const thuEarlier = computeNextRun({ kind: "weekly", day: 4, hour: 7, minute: 0 }, T0);
    expect(thuEarlier).toBe(new Date("2026-01-08T07:00:00").getTime());
    // Same weekday, later time → today.
    const thuLater = computeNextRun({ kind: "weekly", day: 4, hour: 9, minute: 0 }, T0);
    expect(thuLater).toBe(new Date("2026-01-01T09:00:00").getTime());
  });
});

describe("Scheduler notify policy + history", () => {
  it("defaults notify to always and starts with empty history", () => {
    const s = new Scheduler(T0);
    const t = s.add("x", "p", { kind: "interval", everyMs: 5000 }, T0);
    expect(t.notify).toBe("always");
    expect(t.history).toEqual([]);
  });
  it("records bounded run history (most-recent kept, capped at 10)", () => {
    const s = new Scheduler(T0);
    const t = s.add("x", "p", { kind: "interval", everyMs: 5000 }, T0, "on-failure");
    expect(t.notify).toBe("on-failure");
    for (let i = 0; i < 13; i++) s.recordRun(t.id, i % 2 === 0, T0 + i, `run ${i}`);
    const rec = s.get(t.id)!.history;
    expect(rec.length).toBe(10);
    expect(rec[rec.length - 1].note).toBe("run 12");
    expect(rec[0].note).toBe("run 3"); // oldest three dropped
  });
  it("backfills notify/history when restoring a legacy snapshot", () => {
    const legacy = [{ id: "a", label: "l", prompt: "p", schedule: { kind: "once", at: T0 } as const, nextRun: T0, enabled: true, createdAt: T0 }];
    // Simulate a pre-notify snapshot (missing notify/history).
    const restored = new Scheduler(T0, legacy as never);
    const t = restored.get("a")!;
    expect(t.notify).toBe("always");
    expect(t.history).toEqual([]);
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
