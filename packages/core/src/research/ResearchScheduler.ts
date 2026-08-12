import type { EventBus } from "../events/EventBus.js";
import type { Aeon } from "./Aeon.js";
import { COGNITION } from "./cognition.js";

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

// A single mission must never freeze the whole loop. If run() hasn't returned in
// this long, the watchdog frees the scheduler so it keeps going — without this, one
// hung model/network call stalls ALL research (the `running` flag stays true forever;
// the "stuck at 30%, never moves" bug). Set WELL ABOVE the deepest legitimate mission
// budget (depth-5 = 10 min) so it only ever catches a true hang, never a slow-but-
// -progressing deep research run. Depth over speed: thorough missions are expected.
const MISSION_TIMEOUT_MS = 15 * 60_000;

// The reflective-act cadences (every Nth autonomous run) come from the single cognitive-
// rhythm config, so the whole pace tunes in one place: study (a small budget-free break —
// consolidate/self-quiz/wire the graph), curiosity (ask), associate (connect), hypothesize
// (conjecture), forget (prune noise).
const {
  study: STUDY_EVERY,
  curiosity: CURIOSITY_EVERY,
  associate: ASSOCIATE_EVERY,
  hypothesize: HYPOTHESIZE_EVERY,
  forget: FORGET_EVERY,
} = COGNITION.cadence;

export class ResearchScheduler {
  private enabled = false;
  private lastRunAt = 0;
  private runsSinceCuriosity = 0;
  private runsSinceStudy = 0;
  private runsSinceHypothesis = 0;
  private runsSinceForget = 0;
  private runsSinceAssociate = 0;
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
    if (this.runs.length >= this.maxPerWindow) {
      // WEB-research budget is spent for this window — but don't go idle. The budget only
      // limits network research; consolidating, self-quizzing, and strengthening the graph
      // need no web. So Aeon STUDIES what he already has instead of doing nothing. Honors
      // the cooldown (lastRunAt) but never consumes the window budget.
      this.running = true;
      this.lastRunAt = nowMs;
      try {
        await this.o.aeon.studyInternally();
      } catch {
        /* internal study must never disturb the app */
      } finally {
        this.running = false;
      }
      return;
    }

    // Claim the slot BEFORE any async work (curiosity generation is a model call),
    // so a concurrent tick can't double-dispatch.
    this.running = true;
    try {
      // When the queue is deep, STOP enqueuing new work and drain the backlog instead —
      // curiosity/association/hypothesis (and follow-ups) would otherwise grow it unbounded,
      // laggng the Research view. Internal study (below) still runs; it enqueues nothing.
      const backlogged = this.o.aeon.pendingMissions() >= COGNITION.maxPendingBacklog;
      // Curiosity cadence: every few runs, Aeon asks its OWN questions from what it
      // already knows, enriching the queue. Guarded inside Aeon (needs a model + a
      // base of claims); never disturbs the app on failure.
      if (!backlogged && this.runsSinceCuriosity >= CURIOSITY_EVERY) {
        this.runsSinceCuriosity = 0;
        try {
          await this.o.aeon.enqueueCuriosity();
        } catch {
          /* ignore */
        }
      }
      // Study break: a small, budget-FREE pass on what he already has — consolidate,
      // self-quiz, or wire the graph (rotated inside studyInternally). Runs regularly
      // DURING research, not only when the web budget is spent, so he keeps learning.
      if (this.runsSinceStudy >= STUDY_EVERY) {
        this.runsSinceStudy = 0;
        try {
          await this.o.aeon.studyInternally();
        } catch {
          /* ignore */
        }
      }
      // Hypothesis: occasionally form a falsifiable conjecture and queue its test.
      // The test mission is then picked up like any other and judged in run().
      if (!backlogged && this.runsSinceHypothesis >= HYPOTHESIZE_EVERY) {
        this.runsSinceHypothesis = 0;
        try {
          await this.o.aeon.formHypothesis();
        } catch {
          /* ignore */
        }
      }
      // Forgetting: rarely, fade stale noise and prune what's decayed to nothing.
      if (this.runsSinceForget >= FORGET_EVERY) {
        this.runsSinceForget = 0;
        try {
          this.o.aeon.forget(nowMs);
        } catch {
          /* ignore */
        }
      }
      // Association: hunt for a non-obvious cross-domain link. Any question it seeds is
      // picked up like other autonomous missions on a later beat.
      if (!backlogged && this.runsSinceAssociate >= ASSOCIATE_EVERY) {
        this.runsSinceAssociate = 0;
        try {
          await this.o.aeon.findAssociation();
        } catch {
          /* ignore */
        }
      }

      // Priority when idle: queued follow-ups → re-verify a stale claim → seed a
      // standing interest → (fallback) Aeon's self-directed curiosity. Nothing → sleep.
      // A thread of thought fades a little each beat unless something reinforced it.
      this.o.aeon.tickFocus();
      let mission =
        this.o.aeon.nextAutonomousMission() ??
        this.o.aeon.enqueueContradictionResolution() ?? // a drive: resolve his own confusion first
        this.o.aeon.enqueueFocusFollowup() ?? // stay on the current train of thought
        this.o.aeon.enqueueUnderstandingGap() ?? // shore up what he understands poorly
        this.o.aeon.enqueueReverification(nowMs) ??
        this.o.aeon.enqueueFromInterest();
      if (!mission) {
        try {
          mission = await this.o.aeon.enqueueCuriosity();
        } catch {
          mission = undefined;
        }
      }
      if (!mission) return;

      this.runsSinceCuriosity++;
      this.runsSinceStudy++;
      this.runsSinceHypothesis++;
      this.runsSinceForget++;
      this.runsSinceAssociate++;
      this.lastRunAt = nowMs;
      this.runs.push(nowMs);
      this.o.events?.emit("RESEARCH_STARTED", { missionId: mission.id, question: mission.question, autonomous: true });
      // Watchdog: a hung mission (stuck model/network call) must not freeze the loop.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const watchdog = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("mission watchdog timeout")), MISSION_TIMEOUT_MS);
      });
      try {
        await Promise.race([this.o.aeon.run(mission.id), watchdog]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    } catch {
      /* a failed/timed-out autonomous run must never disturb the app */
    } finally {
      this.running = false;
    }
  }
}
