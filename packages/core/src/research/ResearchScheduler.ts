import type { EventBus } from "../events/EventBus.js";
import type { Aeon } from "./Aeon.js";

/**
 * The autonomous research loop (directive §4, decision D2). NOT `while(true)`: a
 * gated tick that runs Aeon continuously but always BEHIND Sable —
 *
 *   - hard-yields to any in-flight Sable turn (interactivity is sacred),
 *   - honors a cooldown between runs (the duty-cycle knob — the ~30/70 split is
 *     just how much of the machine's time this leaves for research),
 *   - caps runs per rolling window (a real resource budget), and
 *   - sleeps when there's nothing valuable queued.
 *
 * Off by default; the owner enables autonomous mode. Even on, it only acts on
 * genuine idle within budget, so it can never make Sable feel slow.
 */
export interface ResearchSchedulerOptions {
  aeon: Aeon;
  /** True while Sable is handling a user turn — the scheduler yields entirely. */
  isBusy: () => boolean;
  events?: EventBus;
  cooldownMs?: number;
  maxPerWindow?: number;
  windowMs?: number;
  now?: () => number;
}

export interface ResearchSchedulerStatus {
  enabled: boolean;
  pending: number;
  lastRunAt: number;
  runsInWindow: number;
  cooldownMs: number;
  maxPerWindow: number;
}

// Higher budget (owner: up to a ~50/50 idle split) — Aeon works more continuously.
// Still yields entirely to any live Sable turn, so interactivity is unaffected.
const DEFAULTS = { cooldownMs: 15_000, maxPerWindow: 30, windowMs: 3_600_000 };

export class ResearchScheduler {
  private enabled = false;
  private lastRunAt = 0;
  private runs: number[] = [];
  private running = false;

  constructor(private readonly o: ResearchSchedulerOptions) {}

  private now(): number {
    return this.o.now ? this.o.now() : Date.now();
  }
  private get cooldownMs(): number {
    return this.o.cooldownMs ?? DEFAULTS.cooldownMs;
  }
  private get maxPerWindow(): number {
    return this.o.maxPerWindow ?? DEFAULTS.maxPerWindow;
  }
  private get windowMs(): number {
    return this.o.windowMs ?? DEFAULTS.windowMs;
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
  }
  isEnabled(): boolean {
    return this.enabled;
  }

  status(): ResearchSchedulerStatus {
    this.prune();
    return {
      enabled: this.enabled,
      pending: this.o.aeon.pendingMissions(),
      lastRunAt: this.lastRunAt,
      runsInWindow: this.runs.length,
      cooldownMs: this.cooldownMs,
      maxPerWindow: this.maxPerWindow,
    };
  }

  private prune(): void {
    const cutoff = this.now() - this.windowMs;
    this.runs = this.runs.filter((t) => t >= cutoff);
  }

  /**
   * One scheduler beat. Safe to call on a short interval — it no-ops unless it's
   * genuinely time to run something. Never throws.
   */
  async tick(): Promise<void> {
    if (!this.enabled || this.running) return;
    if (this.o.isBusy()) return; // yield to Sable
    const nowMs = this.now();
    if (nowMs - this.lastRunAt < this.cooldownMs) return; // duty-cycle
    this.prune();
    if (this.runs.length >= this.maxPerWindow) return; // budget exhausted
    // Priority order when idle: queued follow-ups → re-verify a stale claim
    // (Phase 4 freshness) → seed a standing interest (Phase 5 #7). Nothing → sleep.
    const mission =
      this.o.aeon.nextAutonomousMission() ??
      this.o.aeon.enqueueReverification(nowMs) ??
      this.o.aeon.enqueueFromInterest();
    if (!mission) return;

    this.running = true;
    this.lastRunAt = nowMs;
    this.runs.push(nowMs);
    try {
      this.o.events?.emit("RESEARCH_STARTED", { missionId: mission.id, question: mission.question, autonomous: true });
      await this.o.aeon.run(mission.id);
    } catch {
      /* a failed autonomous run must never disturb the app */
    } finally {
      this.running = false;
    }
  }
}
