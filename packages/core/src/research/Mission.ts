/**
 * A research mission — an explicit unit of investigation for Aeon, the research
 * intelligence. Missions are the currency between Sable and Aeon: Sable (or the
 * owner, or Aeon itself) creates one; Aeon researches it; the result lands in the
 * Knowledge Vault and, if significant, is reported back.
 */

export type MissionOrigin = "owner" | "sable" | "aeon" | "gap" | "contradiction";

export type MissionStatus =
  | "queued"
  | "planning"
  | "researching"
  | "synthesizing"
  | "blocked"
  | "done"
  | "needs_review"
  | "abandoned";

/** Depth 1 (quick answer) → 5 (extended autonomous project). Higher = more evidence. */
export type MissionDepth = 1 | 2 | 3 | 4 | 5;

export interface ResearchBudget {
  /** Max web searches this mission may perform. */
  maxSearches: number;
  /** Max sources to fetch/read. */
  maxSources: number;
  /** Max wall-clock milliseconds. */
  maxMs: number;
}

export interface EvidenceRequirement {
  minSources: number;
  minQuality: number; // 0..1 source-quality floor
}

export interface ResearchMission {
  id: string;
  objective: string;
  question: string;
  secondaryQuestions?: string[];
  origin: MissionOrigin;
  priority: number; // higher = more valuable; dynamic
  depth: MissionDepth;
  scope?: string;
  constraints?: string;
  requiredEvidence?: EvidenceRequirement;
  status: MissionStatus;
  budget: ResearchBudget;
  sourceIds: string[];
  findingIds: string[];
  contradictionIds: string[];
  confidence?: number;
  /** Why research stopped — always recorded when a mission ends (directive §25). */
  stoppedReason?: string;
  reportId?: string;
  relatedMissionIds?: string[];
  /**
   * How many autonomous follow-up hops from an owner/Sable seed (0 = seed). Caps
   * the DISCOVERY→QUESTION→INVESTIGATION loop so it can't recurse forever.
   */
  generation?: number;
  /**
   * The id of the seed mission that started this research thread (a seed's root
   * is itself). Everything sharing a root is one subject — the unit the UI groups
   * into a folder.
   */
  rootId?: string;
  /** Set when this mission re-verifies an existing Vault claim (freshness, §11). */
  verifiesClaimId?: string;
  createdAt: number;
  updatedAt: number;
}

/**
 * Default budgets by depth (directive §17: deeper ⇒ more evidence). Tuned for
 * QUALITY — read more sources so claims can be corroborated (≥2 sources) rather
 * than thinly cited, at the cost of more compute per mission.
 */
export function defaultBudget(depth: MissionDepth): ResearchBudget {
  const table: Record<MissionDepth, ResearchBudget> = {
    1: { maxSearches: 2, maxSources: 3, maxMs: 45_000 },
    2: { maxSearches: 3, maxSources: 6, maxMs: 90_000 },
    3: { maxSearches: 4, maxSources: 9, maxMs: 180_000 },
    4: { maxSearches: 6, maxSources: 14, maxMs: 300_000 },
    5: { maxSearches: 10, maxSources: 20, maxMs: 600_000 },
  };
  return table[depth];
}

/** Default evidence bar by depth. */
export function defaultEvidence(depth: MissionDepth): EvidenceRequirement {
  return { minSources: Math.min(depth + 1, 5), minQuality: 0.3 };
}
