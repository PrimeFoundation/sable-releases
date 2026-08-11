/**
 * The research → engineering bridge (directive §27, Phase 6). Aeon can research a
 * capability gap and produce an IMPROVEMENT PROPOSAL: a grounded, cited
 * recommendation for how Sable might be improved.
 *
 * CRITICAL BOUNDARY: a proposal is advisory only. Aeon never modifies code and
 * never triggers the Forge. Implementing a proposal goes through the existing,
 * owner-gated self-modification path (the Forge), unchanged. Autonomous research
 * informs engineering; it does not authorize it. Ability is never authorization.
 */
export interface ImprovementProposal {
  id: string;
  /** The capability to build or improve. */
  capability: string;
  /** Why — the research conclusion. */
  rationale: string;
  /** The recommended approach, as cited findings. */
  approach: string[];
  /** Known risks / what remains uncertain. */
  risks?: string;
  /** Suggested follow-on work. */
  nextSteps?: string[];
  sources: { title: string; url?: string }[];
  confidence: number;
  missionId: string;
  /** Owner disposition. Aeon only ever sets "proposed"; the owner decides the rest. */
  status: "proposed" | "accepted" | "declined";
  createdAt: number;
}
