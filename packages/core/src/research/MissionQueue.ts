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

  snapshot(): ResearchMission[] {
    return [...this.missions.values()];
  }
}
