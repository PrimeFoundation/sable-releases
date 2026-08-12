/**
 * The KNOWLEDGE ROUTER — the reasoning seam that decides, for a given question, whether
 * existing knowledge already answers it or whether NEW web research is warranted. This is
 * what actually conserves Aeon's research budget: recalling from his Vault is free (same
 * process), so the only scarce resource is web research, and it should fire only when the
 * question is a genuine GAP or the known answer is STALE / weakly held — never when Aeon
 * already knows it well and freshly.
 *
 * Pure and side-effect-free: it takes a `lookup` over existing knowledge and returns a
 * decision. The caller (SableCore) supplies the lookup (Aeon's understandings + Vault, with
 * freshness) and acts on the decision (answer locally vs dispatch research).
 */
export interface RouterHit {
  statement: string;
  confidence: number;
  kind: "understanding" | "claim";
  /** True when the item is past its freshness horizon (claims) — worth re-verifying. */
  stale: boolean;
}

export type RouteDecision = "answer" | "research";

export interface RouteResult {
  decision: RouteDecision;
  /** Fresh, confident items that support answering directly (empty when researching). */
  confident: RouterHit[];
  /** All relevant items considered. */
  hits: RouterHit[];
  reason: string;
}

export interface KnowledgeRouterOptions {
  /** Look up existing knowledge relevant to the question (Aeon's Vault + understandings). */
  lookup: (question: string) => Promise<RouterHit[]>;
  /** Minimum confidence for an item to count as "known well enough to answer". Default 0.55. */
  minConfidence?: number;
}

export class KnowledgeRouter {
  constructor(private readonly o: KnowledgeRouterOptions) {}

  async route(question: string): Promise<RouteResult> {
    let hits: RouterHit[] = [];
    try {
      hits = await this.o.lookup(question);
    } catch {
      hits = []; // lookup failed → treat as a gap; caller decides if research is available
    }
    const min = this.o.minConfidence ?? 0.55;
    const confident = hits.filter((h) => h.confidence >= min && !h.stale);
    if (confident.length > 0) {
      // Aeon already knows this, freshly and confidently — answer from it, spend no budget.
      return { decision: "answer", confident, hits, reason: `known (${confident.length} fresh, confident item${confident.length === 1 ? "" : "s"})` };
    }
    // Otherwise research: refresh a stale-but-known answer, deepen a weak one, or fill a gap.
    const knownButStale = hits.some((h) => h.confidence >= min && h.stale);
    const knownWeakly = hits.length > 0;
    return {
      decision: "research",
      confident: [],
      hits,
      reason: knownButStale ? "known but stale — refresh" : knownWeakly ? "known only weakly — deepen" : "gap — not yet known",
    };
  }
}
