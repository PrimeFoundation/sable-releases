/**
 * THE SENTINEL — Sable's always-on self-monitoring. While Sable runs, the
 * Sentinel continuously exercises every checkable aspect of it (typecheck,
 * tests, build, lint, …), rotating through them so something is always being
 * verified. When a check that was healthy starts failing, that's a detected
 * regression: it's recorded, surfaced, and handed to the self-repair path.
 *
 * "Self-evolving" starts here — Sable can only fix what it notices is broken.
 *
 * This class is pure logic: it does not own a timer or a clock. A host drives it
 * by calling tick() on a schedule (see SableCore), which keeps it fully testable
 * and keeps the expensive check-running outside the detection logic.
 */
import { now } from "@sable/shared";
import type { EventBus } from "../events/EventBus.js";
import type { CheckName, CheckResult } from "./Forge.js";

export interface SentinelRunner {
  runCheck(check: CheckName): Promise<CheckResult>;
}

export interface CheckSnapshot {
  check: CheckName;
  ok: boolean;
  at: number;
  durationMs: number;
  exitCode: number | null;
}

export interface DetectedIssue {
  check: CheckName;
  at: number;
  output: string;
  /** True when this check was healthy (or unseen) before — a fresh regression. */
  isNew: boolean;
}

export interface SentinelStatus {
  running: boolean;
  cycles: number;
  lastRunAt: number;
  checking: CheckName | null;
  /** All last-known results are green (and at least one has run). */
  healthy: boolean | null;
  snapshots: CheckSnapshot[];
  issues: DetectedIssue[];
}

export interface SentinelOptions {
  /** The dimensions to rotate through. */
  checks?: CheckName[];
  /** Called for every detected failure; `isNew` marks a fresh regression. */
  onIssue?: (issue: DetectedIssue) => void | Promise<void>;
  maxIssues?: number;
}

const DEFAULT_CHECKS: CheckName[] = ["typecheck", "test"];

export class Sentinel {
  private idx = 0;
  private busy = false;
  private running = false;
  private cycles = 0;
  private lastRunAt = 0;
  private checking: CheckName | null = null;
  private readonly snapshots = new Map<CheckName, CheckSnapshot>();
  private readonly issues: DetectedIssue[] = [];
  private readonly checks: CheckName[];
  private readonly maxIssues: number;

  constructor(
    private readonly runner: SentinelRunner,
    private readonly events: EventBus,
    private readonly opts: SentinelOptions = {},
  ) {
    this.checks = opts.checks?.length ? opts.checks : DEFAULT_CHECKS;
    this.maxIssues = opts.maxIssues ?? 20;
  }

  setRunning(on: boolean): void {
    if (this.running === on) return;
    this.running = on;
    this.events.emit("SENTINEL_STATE", { running: on });
  }
  get isRunning(): boolean {
    return this.running;
  }

  /**
   * Run the NEXT check in the rotation. No-op when stopped or already mid-check
   * (so a slow check never overlaps the next tick). One dimension per tick keeps
   * background CPU bounded while still sweeping everything over time.
   */
  async tick(): Promise<void> {
    if (!this.running || this.busy) return;
    this.busy = true;
    const check = this.checks[this.idx % this.checks.length]!;
    this.idx++;
    this.checking = check;
    this.events.emit("SENTINEL_CHECK", { check, phase: "start" });
    try {
      const res = await this.runner.runCheck(check);
      const at = now();
      const prev = this.snapshots.get(check);
      this.snapshots.set(check, { check, ok: res.ok, at, durationMs: res.durationMs, exitCode: res.exitCode });
      this.cycles++;
      this.lastRunAt = at;
      this.events.emit("SENTINEL_CHECK", { check, phase: "done", ok: res.ok });
      if (!res.ok) {
        const isNew = !prev || prev.ok;
        const issue: DetectedIssue = { check, at, output: (res.output || "").slice(-2000), isNew };
        this.issues.unshift(issue);
        if (this.issues.length > this.maxIssues) this.issues.pop();
        this.events.emit("SENTINEL_ISSUE", issue);
        // Only hand a FRESH regression to repair — re-detecting a known-broken
        // check every sweep must not spawn repeated repair attempts.
        if (isNew) await this.opts.onIssue?.(issue);
      }
    } catch {
      // A check that throws (tooling error) is an environment signal, not a code
      // bug to repair; leave the prior snapshot and move on.
    } finally {
      this.checking = null;
      this.busy = false;
    }
  }

  status(): SentinelStatus {
    const snapshots = [...this.snapshots.values()];
    return {
      running: this.running,
      cycles: this.cycles,
      lastRunAt: this.lastRunAt,
      checking: this.checking,
      healthy: snapshots.length === 0 ? null : snapshots.every((s) => s.ok),
      snapshots,
      issues: [...this.issues],
    };
  }
}
