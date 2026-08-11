import type { ResearchMission } from "./Mission.js";

/**
 * The pending-and-past record of research missions, ordered by value. Phase 1
 * uses it as durable storage + a simple priority picker; the autonomous
 * scheduler (Phase 3) will layer richer scoring on top of `nextRunnable()`.
 */
export class MissionQueue {
  private readonly missions = new Map<string, ResearchMission>();

  constructor(snapshot?: ResearchMission[]) {
    for (const m of snapshot ?? []) this.missions.set(m.id, m);
  }

  add(mission: ResearchMission): void {
    this.missions.set(mission.id, mission);
  }

  get(id: string): ResearchMission | undefined {
    return this.missions.get(id);
  }

  update(id: string, patch: Partial<ResearchMission>): ResearchMission | undefined {
    const m = this.missions.get(id);
    if (!m) return undefined;
    const next = { ...m, ...patch, updatedAt: Date.now() };
    this.missions.set(id, next);
    return next;
  }

  /** All missions, newest first. */
  list(): ResearchMission[] {
    return [...this.missions.values()].sort((a, b) => b.createdAt - a.createdAt);
  }

  /** The highest-priority mission still waiting to run (ties broken by age). */
  nextRunnable(): ResearchMission | undefined {
    return [...this.missions.values()]
      .filter((m) => m.status === "queued")
      .sort((a, b) => b.priority - a.priority || a.createdAt - b.createdAt)[0];
  }

  pending(): number {
    return [...this.missions.values()].filter((m) => m.status === "queued").length;
  }

  /**
   * Safety backstop for unattended runs: keep every active mission (queued /
   * researching / needs_review) and the newest `maxTerminal` finished ones,
   * dropping older completed bookkeeping. The KNOWLEDGE lives in the Vault, not
   * here, so this never loses research — only stale mission records.
   */
  prune(maxTerminal: number): void {
    const terminal = [...this.missions.values()]
      .filter((m) => m.status === "done" || m.status === "abandoned")
      .sort((a, b) => b.updatedAt - a.updatedAt);
    for (const m of terminal.slice(maxTerminal)) this.missions.delete(m.id);
  }

  snapshot(): ResearchMission[] {
    return [...this.missions.values()];
  }
}
