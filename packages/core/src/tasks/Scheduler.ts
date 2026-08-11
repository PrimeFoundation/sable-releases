import { createId } from "@sable/shared";

/**
 * Scheduled work: reminders, recurring jobs, "every morning brief me." A real
 * assistant acts on time, not only on command. This is pure schedule logic —
 * next-run math, due detection, advancing after a fire — driven by a host timer
 * (see SableCore), which keeps it exact and testable without real clocks.
 */
export type Schedule =
  | { kind: "once"; at: number }
  | { kind: "interval"; everyMs: number }
  | { kind: "daily"; hour: number; minute: number };

export interface ScheduledTask {
  id: string;
  label: string;
  /** What Sable should do when this fires (fed to a turn). */
  prompt: string;
  schedule: Schedule;
  nextRun: number;
  lastRun?: number;
  enabled: boolean;
  createdAt: number;
}

function nextDaily(from: number, hour: number, minute: number): number {
  const d = new Date(from);
  d.setHours(hour, minute, 0, 0);
  let t = d.getTime();
  if (t <= from) t += 86_400_000;
  return t;
}

/** Compute the next fire time for a schedule, at or after `from`. */
export function computeNextRun(schedule: Schedule, from: number): number {
  switch (schedule.kind) {
    case "once": return schedule.at;
    case "interval": return from + Math.max(1000, schedule.everyMs);
    case "daily": return nextDaily(from, schedule.hour, schedule.minute);
  }
}

export class Scheduler {
  private tasks = new Map<string, ScheduledTask>();

  constructor(now: number, snapshot?: ScheduledTask[]) {
    for (const t of snapshot ?? []) this.tasks.set(t.id, t);
    void now;
  }

  add(label: string, prompt: string, schedule: Schedule, now: number): ScheduledTask {
    const task: ScheduledTask = {
      id: createId("sched"),
      label,
      prompt,
      schedule,
      nextRun: computeNextRun(schedule, now),
      enabled: true,
      createdAt: now,
    };
    this.tasks.set(task.id, task);
    return task;
  }

  remove(id: string): boolean {
    return this.tasks.delete(id);
  }

  setEnabled(id: string, enabled: boolean): void {
    const t = this.tasks.get(id);
    if (t) t.enabled = enabled;
  }

  list(): ScheduledTask[] {
    return [...this.tasks.values()].sort((a, b) => a.nextRun - b.nextRun);
  }

  /** Enabled tasks that are due at `now`. */
  due(now: number): ScheduledTask[] {
    return this.list().filter((t) => t.enabled && t.nextRun <= now);
  }

  /**
   * Record that a task fired: set lastRun and advance nextRun. A one-shot task is
   * disabled after firing; recurring tasks reschedule from `now`.
   */
  markFired(id: string, now: number): void {
    const t = this.tasks.get(id);
    if (!t) return;
    t.lastRun = now;
    if (t.schedule.kind === "once") {
      t.enabled = false;
    } else {
      t.nextRun = computeNextRun(t.schedule, now);
    }
  }

  snapshot(): ScheduledTask[] {
    return this.list();
  }
}
