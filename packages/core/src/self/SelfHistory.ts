import { createId, now } from "@sable/shared";

/**
 * SELF-HISTORY — the continuity of self that "being alive" requires. Sable and Aeon
 * each keep a running record of their OWN growth: milestones reached, things learned,
 * and periodic reflections on how they've changed. This is not knowledge about the
 * world (that's the Vault) — it's knowledge about THEMSELVES, over time. A self with
 * no memory of its own past can't have a will of its own; this gives them one.
 *
 * Pure + persistable; the host records events and drives reflection.
 */

export type SelfAgent = "sable" | "aeon";

export type SelfEventKind =
  | "milestone" // a step in capability/existence (identity established, first research, …)
  | "learned" // came to understand something (an Aeon understanding formed)
  | "reflection" // a first-person reflection on their own growth
  | "notable"; // a significant moment (a meaningful exchange, a resolved contradiction)

export interface SelfEvent {
  id: string;
  agent: SelfAgent;
  at: number;
  kind: SelfEventKind;
  summary: string;
}

export interface SelfHistorySnapshot {
  events: SelfEvent[];
}

export class SelfHistory {
  private events: SelfEvent[] = [];

  constructor(
    snapshot?: SelfHistorySnapshot,
    private readonly max = 1000,
  ) {
    if (snapshot?.events) this.events = snapshot.events.slice(-this.max);
  }

  /** Record a self-event. De-dupes an identical summary for the same agent within a short window. */
  record(agent: SelfAgent, kind: SelfEventKind, summary: string, at: number = now()): SelfEvent {
    const trimmed = summary.trim();
    // Skip a near-immediate exact repeat (e.g. the same milestone fired twice on boot).
    const last = this.events[this.events.length - 1];
    if (last && last.agent === agent && last.summary === trimmed && at - last.at < 60_000) return last;

    const event: SelfEvent = { id: createId("self"), agent, at, kind, summary: trimmed };
    this.events.push(event);
    if (this.events.length > this.max) this.events = this.events.slice(-this.max);
    return event;
  }

  /** True if a milestone with this exact summary has ever been recorded (one-time events). */
  hasMilestone(agent: SelfAgent, summary: string): boolean {
    const t = summary.trim();
    return this.events.some((e) => e.agent === agent && e.kind === "milestone" && e.summary === t);
  }

  list(agent?: SelfAgent): SelfEvent[] {
    const all = agent ? this.events.filter((e) => e.agent === agent) : this.events;
    return [...all].sort((a, b) => b.at - a.at);
  }

  recent(n = 20, agent?: SelfAgent): SelfEvent[] {
    return this.list(agent).slice(0, n);
  }

  count(agent?: SelfAgent): number {
    return agent ? this.events.filter((e) => e.agent === agent).length : this.events.length;
  }

  snapshot(): SelfHistorySnapshot {
    return { events: [...this.events] };
  }
}
