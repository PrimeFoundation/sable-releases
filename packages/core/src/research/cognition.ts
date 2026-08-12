/**
 * Aeon's COGNITIVE RHYTHM — the single tuning surface for how his mind paces itself.
 *
 * Two knobs govern every reflective act:
 *   • cadence  — how often, measured in autonomous RUNS, the act is attempted. Lower =
 *     more frequent. Raw research still happens every eligible run; these reflective acts
 *     are layered on top at these intervals.
 *   • minClaims — how much he must already know before the act is worthwhile at all.
 *
 * The cadence ordering is deliberate and expresses what kind of mind he is — a deep
 * thinker, not a fact-hoarder (per the owner's intent):
 *
 *   curiosity (4)  →  associate (7)  →  consolidate (8)  →  hypothesize (10)  →  forget (12)
 *   ── most frequent ────────────────────────────────────────────── least frequent ──
 *
 * He asks questions most often, then looks for connections, then distills what he has,
 * then dares a conjecture, and only occasionally lets go of noise. The minClaims gates
 * ensure the higher-order acts (association, hypothesis) wait until there's real breadth
 * to work with — so they emerge naturally as a session matures rather than firing on an
 * empty mind. They are reached by ACCUMULATION over a real session, not by density; a
 * short demo only trips them because it front-loads many missions.
 *
 * Change values HERE, in one place, and the whole rhythm shifts coherently. The
 * invariants in cognition.test.ts lock the intended relationships so an edit can't
 * silently break the rhythm (e.g. make forgetting more frequent than thinking).
 */
export const COGNITION = {
  /** How often each reflective act is attempted, in autonomous runs (lower = more often). */
  cadence: {
    curiosity: 4,
    associate: 7,
    consolidate: 8,
    hypothesize: 10,
    forget: 12,
  },
  /** Minimum claims in the Vault before an act is worth doing. */
  minClaims: {
    understanding: 3, // a single topic needs only a few claims to distill
    curiosity: 12, // ask good questions once there's a base to ask about
    association: 12, // cross-domain links need breadth across domains
    hypothesis: 14, // a conjecture needs the most grounding — just above association
  },
} as const;
