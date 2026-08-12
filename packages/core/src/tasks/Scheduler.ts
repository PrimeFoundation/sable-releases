import { createId } from "@sable/shared";

/**
 * Scheduled work: reminders, recurring jobs, "every morning brief me," "every
 * Sunday check for developments." A real assistant acts on time, not only on
 * command. This is pure schedule logic — next-run math, due detection, advancing
 * after a fire — driven by a host timer (see SableCore), which keeps it exact and
 * testable without real clocks.
 *
 * A fired task runs as a full Orchestrator turn, so time TRIGGERS COGNITION: Sable
 * re-evaluates current state rather than replaying a frozen prompt, and every tool
 * it reaches for is still gated by Guardians. The scheduler is only infrastructure;
 * it never becomes a second intelligence.
 */
export type Schedule =
  | { kind: "once"; at: number }
  | { kind: "interval"; everyMs: number }
  | { kind: "daily"; hour: number; minute: number }
  /** day: 0=Sun … 6=Sat, local time. "Every Sunday at 9am." */
  | { kind: "weekly"; day: number; hour: number; minute: number };

/**
 * How much the owner should be interrupted when a task fires. The task still runs;
 * this governs the proactive ping only — so monitoring can be quiet (§17).
 *  - always: ping every run (default; preserves prior behaviour)
 *  - on-change: reserved for meaningful-change detection; treated as always for now
 *  - on-failure: ping only when the run errors
 *  - silent: never ping (log/history only)
 */
export type NotifyPolicy = "always" | "on-change" | "on-failure" | "silent";

/** One line of execution history — answers "what happened / what failed." */
export interface RunRecord {
  at: number;
  ok: boolean;
  note?: string;
}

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
  /** Interruption policy for the owner ping. Defaults to "always". */
  notify: NotifyPolicy;
  /** Bounded execution history (most-recent last, capped). */
  history: RunRecord[];
}

const HISTORY_CAP = 10;

function nextDaily(from: number, hour: number, minute: number): number {
  const d = new Date(from);
  d.setHours(hour, minute, 0, 0);
  let t = d.getTime();
  if (t <= from) t += 86_400_000;
  return t;
}

function nextWeekly(from: number, day: number, hour: number, minute: number): number {
  const d = new Date(from);
  const targetDay = ((day % 7) + 7) % 7;
  const dayDelta = (targetDay - d.getDay() + 7) % 7;
  d.setDate(d.getDate() + dayDelta);
  d.setHours(hour, minute, 0, 0);
  let t = d.getTime();
  if (t <= from) t += 7 * 86_400_000;
  return t;
}

/** Compute the next fire time for a schedule, at or after `from`. */
export function computeNextRun(schedule: Schedule, from: number): number {
  switch (schedule.kind) {
    case "once": return schedule.at;
    case "interval": return from + Math.max(1000, schedule.everyMs);
    case "daily": return nextDaily(from, schedule.hour, schedule.minute);
    case "weekly": return nextWeekly(from, schedule.day, schedule.hour, schedule.minute);
  }
}

export class Scheduler {
  private tasks = new Map<string, ScheduledTask>();

  constructor(now: number, snapshot?: ScheduledTask[]) {
    // Older snapshots predate notify/history — backfill so restore never loses tasks.
    for (const t of snapshot ?? []) {
      this.tasks.set(t.id, { ...t, notify: t.notify ?? "always", history: t.history ?? [] });
    }
    void now;
  }

  add(label: string, prompt: string, schedule: Schedule, now: number, notify: NotifyPolicy = "always"): ScheduledTask {
    const task: ScheduledTask = {
      id: createId("sched"),
      label,
      prompt,
      schedule,
      nextRun: computeNextRun(schedule, now),
      enabled: true,
      createdAt: now,
      notify,
      history: [],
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

  get(id: string): ScheduledTask | undefined {
    return this.tasks.get(id);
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

  /** Append an execution outcome to the task's bounded history. */
  recordRun(id: string, ok: boolean, now: number, note?: string): void {
    const t = this.tasks.get(id);
    if (!t) return;
    t.history.push({ at: now, ok, note });
    if (t.history.length > HISTORY_CAP) t.history.splice(0, t.history.length - HISTORY_CAP);
  }

  snapshot(): ScheduledTask[] {
    return this.list();
  }
}
