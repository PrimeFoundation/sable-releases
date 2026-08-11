import { createId, now } from "@sable/shared";
import type { EmbeddingProvider } from "../embeddings/EmbeddingProvider.js";
import { SemanticIndex } from "../embeddings/SemanticIndex.js";
import type { StoredVector } from "../embeddings/VectorStore.js";

/**
 * The Knowledge Vault — Aeon's store of world-knowledge WITH provenance. This is
 * deliberately separate from Sable's conversation memory and from the user's RAG
 * KnowledgeBase (directive §18): those answer "what about the user/their docs?";
 * the Vault answers "what does the system know about the world, and why does it
 * believe it?"
 *
 * A claim is never a bare AI-generated statement — it always carries its sources,
 * a confidence, and an explicit belief tier. Discovery is not belief (directive
 * §21): autonomous research may only reach VALIDATED; promotion to TRUSTED /
 * INTEGRATED is Sable's or the owner's call.
 */

export type SourceType =
  | "primary"
  | "peer_reviewed"
  | "official_docs"
  | "government"
  | "standard"
  | "journalism"
  | "expert"
  | "community"
  | "anonymous"
  | "unknown";

/** Rough authority weight per source type (directive §9). Feeds claim confidence. */
export const SOURCE_QUALITY: Record<SourceType, number> = {
  primary: 0.95,
  peer_reviewed: 0.9,
  official_docs: 0.85,
  government: 0.8,
  standard: 0.85,
  journalism: 0.6,
  expert: 0.65,
  community: 0.4,
  anonymous: 0.2,
  unknown: 0.3,
};

export interface Source {
  id: string;
  url?: string;
  title: string;
  type: SourceType;
  author?: string;
  publishedAt?: number;
  retrievedAt: number;
  qualityScore: number;
  missionId?: string;
}

/** How fast a claim's truth is expected to age (directive §11). */
export type FreshnessClass = "static" | "slow" | "moderate" | "fast" | "volatile";

/** Belief lifecycle (directive §21). Autonomous research caps at "validated". */
export type BeliefTier = "discovered" | "processed" | "validated" | "trusted" | "integrated";

/** Epistemic label surfaced to Sable so it can qualify what it says. */
export type Epistemic = "known" | "likely" | "possible" | "uncertain" | "disputed" | "unknown";

export interface Claim {
  id: string;
  statement: string;
  sourceIds: string[];
  evidence?: string;
  confidence: number; // 0..1
  tier: BeliefTier;
  epistemic: Epistemic;
  freshness: FreshnessClass;
  lastVerified: number;
  missionId?: string;
  createdAt: number;
}

/** A claim returned from a query, with its resolved sources for provenance. */
export interface VaultHit {
  claim: Claim;
  sources: Source[];
  score: number;
}

export interface VaultSnapshot {
  sources: Source[];
  claims: Claim[];
  index: StoredVector<{ claimId: string }>[];
}

/** Map a confidence to an epistemic label (single source of truth). */
export function epistemicFor(confidence: number, disputed = false): Epistemic {
  if (disputed) return "disputed";
  if (confidence >= 0.8) return "known";
  if (confidence >= 0.6) return "likely";
  if (confidence >= 0.4) return "possible";
  if (confidence > 0) return "uncertain";
  return "unknown";
}

export class KnowledgeVault {
  private readonly sources = new Map<string, Source>();
  private readonly claims = new Map<string, Claim>();
  private readonly index: SemanticIndex<{ claimId: string }>;

  constructor(embedder: EmbeddingProvider, snapshot?: VaultSnapshot) {
    this.index = snapshot?.index ? SemanticIndex.restore(embedder, snapshot.index) : new SemanticIndex(embedder);
    for (const s of snapshot?.sources ?? []) this.sources.set(s.id, s);
    for (const c of snapshot?.claims ?? []) this.claims.set(c.id, c);
  }

  /** Register a source, scoring its authority from its type. */
  addSource(input: Omit<Source, "id" | "retrievedAt" | "qualityScore"> & { retrievedAt?: number }): Source {
    const source: Source = {
      id: createId("src"),
      retrievedAt: input.retrievedAt ?? now(),
      qualityScore: SOURCE_QUALITY[input.type],
      ...input,
    };
    this.sources.set(source.id, source);
    return source;
  }

  /**
   * Record a claim with provenance. Confidence, if not given, is derived from the
   * cited sources' quality and count — corroboration raises it. The belief tier
   * is clamped so autonomous research can never assert TRUSTED/INTEGRATED here.
   */
  async addClaim(input: {
    statement: string;
    sourceIds: string[];
    evidence?: string;
    confidence?: number;
    tier?: BeliefTier;
    freshness?: FreshnessClass;
    missionId?: string;
    disputed?: boolean;
  }): Promise<Claim> {
    const confidence = input.confidence ?? this.deriveConfidence(input.sourceIds);
    const tier = clampTier(input.tier ?? "processed");
    const claim: Claim = {
      id: createId("clm"),
      statement: input.statement,
      sourceIds: input.sourceIds,
      evidence: input.evidence,
      confidence,
      tier,
      epistemic: epistemicFor(confidence, input.disputed),
      freshness: input.freshness ?? "moderate",
      lastVerified: now(),
      missionId: input.missionId,
      createdAt: now(),
    };
    this.claims.set(claim.id, claim);
    // Semantic indexing is best-effort: if the embedder is down/unpulled, keep
    // the claim (with full provenance) rather than crashing the mission — it just
    // won't be semantically queryable until re-indexed. Research still delivers.
    try {
      await this.index.add(claim.id, claim.statement, { claimId: claim.id });
    } catch {
      /* claim retained un-indexed */
    }
    return claim;
  }

  /** Confidence from cited sources: best source quality, nudged up by corroboration. */
  private deriveConfidence(sourceIds: string[]): number {
    const qualities = sourceIds.map((id) => this.sources.get(id)?.qualityScore ?? 0).filter((q) => q > 0);
    if (qualities.length === 0) return 0.2;
    const best = Math.max(...qualities);
    const corroboration = Math.min(0.15, 0.05 * (qualities.length - 1));
    return Math.min(0.99, best + corroboration);
  }

  /** Semantic query over claims, returning each with its resolved sources. */
  async query(question: string, topK = 5, minScore = -Infinity): Promise<VaultHit[]> {
    let hits;
    try {
      hits = await this.index.search(question, topK, minScore);
    } catch {
      return []; // embedder unavailable → no semantic results (never throws to callers)
    }
    const out: VaultHit[] = [];
    for (const h of hits) {
      const claim = this.claims.get(h.payload.claimId);
      if (!claim) continue;
      out.push({
        claim,
        sources: claim.sourceIds.map((id) => this.sources.get(id)).filter((s): s is Source => !!s),
        score: h.score,
      });
    }
    return out;
  }

  getSource(id: string): Source | undefined {
    return this.sources.get(id);
  }
  getClaim(id: string): Claim | undefined {
    return this.claims.get(id);
  }
  counts(): { sources: number; claims: number } {
    return { sources: this.sources.size, claims: this.claims.size };
  }
  snapshot(): VaultSnapshot {
    return { sources: [...this.sources.values()], claims: [...this.claims.values()], index: this.index.snapshot() };
  }
}

/** Autonomous research may not assert trusted/integrated belief (directive §21). */
function clampTier(tier: BeliefTier): BeliefTier {
  return tier === "trusted" || tier === "integrated" ? "validated" : tier;
}
