import { createId, now } from "@sable/shared";
import type { EmbeddingProvider } from "../embeddings/EmbeddingProvider.js";
import { SemanticIndex } from "../embeddings/SemanticIndex.js";
import type { StoredVector } from "../embeddings/VectorStore.js";
import { type Reranker, rerankByRelevance } from "../embeddings/Reranker.js";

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
  /**
   * Monotonic revision counter — bumped every time the claim changes (re-verified,
   * confidence recalibrated, tier graduated, faded, or reconciled). Lets anything holding
   * a REFERENCE to this claim (e.g. Sable) detect a revision with a single integer compare,
   * without copying the claim. Absent on claims from before versioning → treated as 1.
   */
  version: number;
}

/** A recorded disagreement between two claims (directive §10). Never silently resolved. */
export interface Contradiction {
  id: string;
  claimA: string;
  claimB: string;
  statementA: string;
  statementB: string;
  status: "unresolved" | "resolved";
  detectedAt: number;
}

/** A typed edge in the knowledge graph (directive §7 relationships). */
export type RelationKind = "related" | "corroborates" | "contradicts";
export interface Relationship {
  id: string;
  from: string; // claim id
  to: string; // claim id
  kind: RelationKind;
}

const DAY = 24 * 60 * 60 * 1000;
/** How long a claim of each freshness class stays trusted before re-verification (directive §11). */
export const FRESHNESS_HORIZON_MS: Record<FreshnessClass, number> = {
  static: Number.POSITIVE_INFINITY,
  slow: 180 * DAY,
  moderate: 60 * DAY,
  fast: 14 * DAY,
  volatile: 2 * DAY,
};

/** A claim is due for re-verification once it's older than its freshness horizon. */
export function isStale(claim: Claim, atMs: number): boolean {
  return atMs - claim.lastVerified > FRESHNESS_HORIZON_MS[claim.freshness];
}

/** SELECTIVE FORGETTING knobs (directive §11; roadmap mind-capability #5). Conservative
 *  by design — a mind lets go of noise, not of knowledge it has actually validated. */
const MIN_FORGET_AGE_MS = 30 * DAY; // nothing recent is ever forgotten
const FADE_CONF_MAX = 0.4; // only weak (uncertain/low-possible) claims fade at all
const FADE_FACTOR = 0.85; // how much confidence a stale, weak claim loses per pass
const PRUNE_FLOOR = 0.12; // below this, a faded ISOLATED claim is noise worth removing
const MAX_FORGET_PER_PASS = 20; // never delete a lot at once — gentle, bounded

/** Reranking (two-stage retrieval) knobs. */
const RERANK_CANDIDATES = 30; // how wide the bi-encoder casts before the reranker prunes
const RERANK_TIMEOUT_MS = 8_000; // a slow reranker falls back to embedding order, never blocks
const RERANK_BLEND = 0.6; // weight on the reranker vs the (normalized) embedding score

/** A claim returned from a query, with its resolved sources and graph neighbors. */
export interface VaultHit {
  claim: Claim;
  sources: Source[];
  score: number;
  related?: { statement: string; kind: RelationKind }[];
}

export interface VaultSnapshot {
  sources: Source[];
  claims: Claim[];
  contradictions?: Contradiction[];
  relationships?: Relationship[];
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
  private readonly contradictions = new Map<string, Contradiction>();
  private readonly relationships = new Map<string, Relationship>();
  private readonly index: SemanticIndex<{ claimId: string }>;

  private reranker?: Reranker;

  constructor(embedder: EmbeddingProvider, snapshot?: VaultSnapshot, reranker?: Reranker) {
    this.index = snapshot?.index ? SemanticIndex.restore(embedder, snapshot.index) : new SemanticIndex(embedder);
    this.reranker = reranker;
    for (const s of snapshot?.sources ?? []) this.sources.set(s.id, s);
    for (const c of snapshot?.claims ?? []) {
      if (c.version === undefined) c.version = 1; // backfill pre-versioning claims
      this.claims.set(c.id, c);
    }
    for (const c of snapshot?.contradictions ?? []) this.contradictions.set(c.id, c);
    for (const r of snapshot?.relationships ?? []) this.relationships.set(r.id, r);
  }

  /** Attach (or replace) the precision-stage reranker used by query(). */
  setReranker(reranker: Reranker | undefined): void {
    this.reranker = reranker;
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
      version: 1,
    };
    this.claims.set(claim.id, claim);
    // Semantic indexing is best-effort: if the embedder is down/unpulled, keep
    // the claim (with full provenance) rather than crashing the mission — it just
    // won't be semantically queryable until re-indexed. Research still delivers.
    try {
      await this.index.add(claim.id, claim.statement, { claimId: claim.id });
      await this.reconcile(claim);
      await this.linkRelated(claim);
    } catch {
      /* claim retained un-indexed / unreconciled */
    }
    return claim;
  }

  /** Add a de-duplicated typed edge to the knowledge graph. */
  private addEdge(from: string, to: string, kind: RelationKind): void {
    if (from === to) return;
    for (const r of this.relationships.values()) {
      if (r.kind === kind && ((r.from === from && r.to === to) || (r.from === to && r.to === from))) return;
    }
    const r: Relationship = { id: createId("rel"), from, to, kind };
    this.relationships.set(r.id, r);
  }

  /** Link a claim to its semantically-near neighbors as generic "related" edges. */
  private async linkRelated(claim: Claim): Promise<void> {
    const hits = await this.index.search(claim.statement, 5, 0.6);
    for (const h of hits) {
      if (h.payload.claimId !== claim.id && this.claims.has(h.payload.claimId)) {
        this.addEdge(claim.id, h.payload.claimId, "related");
      }
    }
  }

  /**
   * Rebuild ALL graph edges from the current claims. Needed to backfill claims
   * that were stored before edges existed (relationships otherwise only form as
   * new claims land). Recomputes edges only — never mutates claim confidence — so
   * it's safe to run repeatedly.
   */
  async rebuildRelationships(): Promise<number> {
    this.relationships.clear();
    let processed = 0;
    for (const claim of this.claims.values()) {
      // Yield periodically so a large Vault's rebuild (thousands of embed+search calls)
      // doesn't freeze the UI thread it currently shares — it stays responsive, just busy.
      if (++processed % 200 === 0) await new Promise((r) => setTimeout(r, 0));
      // Use the claim's ALREADY-stored vector — no re-embedding. Pure in-memory cosine,
      // so rebuilding thousands of edges is fast and never re-hits the embedder.
      const hits = this.index.searchById(claim.id, 6, 0.6);
      for (const h of hits) {
        if (h.payload.claimId === claim.id || !this.claims.has(h.payload.claimId)) continue;
        const other = this.claims.get(h.payload.claimId)!;
        if (h.score >= 0.82) {
          this.addEdge(claim.id, other.id, polarityDiffers(claim.statement, other.statement) ? "contradicts" : "corroborates");
        } else {
          this.addEdge(claim.id, other.id, "related");
        }
      }
    }
    return this.relationships.size;
  }

  /**
   * Reconcile a new claim against the closest existing one (directive §10, model-
   * free first pass): near-duplicate + opposite polarity ⇒ a recorded
   * CONTRADICTION (both marked disputed, confidence damped, never silently
   * chosen); near-duplicate + same polarity ⇒ CORROBORATION (merge sources, nudge
   * confidence up, refresh lastVerified — this is confidence calibration).
   */
  private async reconcile(claim: Claim): Promise<void> {
    const hits = await this.index.search(claim.statement, 3, 0.82);
    for (const h of hits) {
      if (h.payload.claimId === claim.id) continue;
      const other = this.claims.get(h.payload.claimId);
      if (!other) continue;
      if (polarityDiffers(claim.statement, other.statement)) {
        const c: Contradiction = {
          id: createId("ctr"),
          claimA: claim.id,
          claimB: other.id,
          statementA: claim.statement,
          statementB: other.statement,
          status: "unresolved",
          detectedAt: now(),
        };
        this.contradictions.set(c.id, c);
        this.addEdge(claim.id, other.id, "contradicts");
        for (const cl of [claim, other]) {
          cl.epistemic = "disputed";
          cl.confidence = Math.min(cl.confidence, 0.5);
          this.revise(cl);
        }
      } else {
        const merged = new Set([...other.sourceIds, ...claim.sourceIds]);
        other.sourceIds = [...merged];
        other.confidence = Math.min(0.99, other.confidence + 0.05);
        other.epistemic = epistemicFor(other.confidence);
        other.lastVerified = now();
        this.revise(other);
        this.addEdge(claim.id, other.id, "corroborates");
      }
      break; // reconcile only against the single closest match
    }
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
    // Two-stage retrieval: when a reranker is present, cast a WIDER net with the bi-encoder
    // (recall), then let the reranker pick the sharpest few (precision).
    const candidateK = this.reranker ? Math.max(topK, RERANK_CANDIDATES) : topK;
    let hits;
    try {
      hits = await this.index.search(question, candidateK, minScore);
    } catch {
      return []; // embedder unavailable → no semantic results (never throws to callers)
    }
    let out: VaultHit[] = [];
    for (const h of hits) {
      const claim = this.claims.get(h.payload.claimId);
      if (!claim) continue;
      out.push({
        claim,
        sources: claim.sourceIds.map((id) => this.sources.get(id)).filter((s): s is Source => !!s),
        score: h.score,
        related: this.relatedTo(claim.id)
          .slice(0, 4)
          .map((r) => ({ statement: r.claim.statement, kind: r.kind })),
      });
    }
    if (this.reranker && out.length > 1) out = await this.applyRerank(question, out);
    return out.slice(0, topK);
  }

  /**
   * Precision stage: re-score candidates with the reranker and blend that with the
   * (normalized) embedding score, so the passages that actually answer the question rise.
   * Bounded and fail-safe — on error or timeout it returns the embedding order untouched,
   * so retrieval never gets worse or slower than the bi-encoder alone.
   */
  private applyRerank(question: string, hits: VaultHit[]): Promise<VaultHit[]> {
    return rerankByRelevance(
      this.reranker!,
      question,
      hits,
      (h) => h.claim.statement,
      (h) => h.score,
      (h, score) => ({ ...h, score }),
      { blend: RERANK_BLEND, timeoutMs: RERANK_TIMEOUT_MS },
    );
  }

  getSource(id: string): Source | undefined {
    return this.sources.get(id);
  }
  getClaim(id: string): Claim | undefined {
    return this.claims.get(id);
  }
  /** Record a revision — bump the version so reference-holders can detect the change. */
  private revise(c: Claim): void {
    c.version = (c.version ?? 1) + 1;
  }

  /** Resolve a claim to its live, provenance-bearing form — what a reference-holder reads. */
  resolveClaim(id: string): { statement: string; confidence: number; version: number; verifiedAt: number; tier: BeliefTier; epistemic: Epistemic; sources: { title: string; url?: string; type?: string }[] } | undefined {
    const c = this.claims.get(id);
    if (!c) return undefined;
    return {
      statement: c.statement,
      confidence: c.confidence,
      version: c.version ?? 1,
      verifiedAt: c.lastVerified,
      tier: c.tier,
      epistemic: c.epistemic,
      sources: c.sourceIds.map((sid) => this.sources.get(sid)).filter((s): s is Source => !!s).map((s) => ({ title: s.title, url: s.url, type: s.type })),
    };
  }
  /**
   * Set a claim's belief TIER — the graduation lever (directive §21). Autonomous research
   * is capped at "validated" (see clampTier); this is how the OWNER elevates vetted
   * knowledge to "trusted" / "integrated" (or revokes it). Belief, unlike evidence
   * strength (confidence), is a decision — so it's set explicitly, never derived.
   */
  setTier(id: string, tier: BeliefTier): Claim | undefined {
    const c = this.claims.get(id);
    if (!c) return undefined;
    c.tier = tier;
    this.revise(c);
    return c;
  }
  /** Claims at or above a given belief tier — e.g. everything the owner has trusted. */
  claimsAtTier(...tiers: BeliefTier[]): Claim[] {
    const want = new Set(tiers);
    return [...this.claims.values()].filter((c) => want.has(c.tier));
  }
  getContradictions(): Contradiction[] {
    return [...this.contradictions.values()];
  }
  /** How many claims are stored (a base signal for whether Aeon has enough to be curious). */
  claimCount(): number {
    return this.claims.size;
  }
  /** A sample of claims for curiosity/context — newest first, capped. */
  sampleClaims(n = 24): Claim[] {
    return [...this.claims.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, n);
  }
  /** The claims linked to a given claim, with the edge type — one hop in the graph. */
  relatedTo(claimId: string): { claim: Claim; kind: RelationKind }[] {
    const out: { claim: Claim; kind: RelationKind }[] = [];
    for (const r of this.relationships.values()) {
      const otherId = r.from === claimId ? r.to : r.to === claimId ? r.from : undefined;
      if (!otherId) continue;
      const claim = this.claims.get(otherId);
      if (claim) out.push({ claim, kind: r.kind });
    }
    return out;
  }
  relationshipCount(): number {
    return this.relationships.size;
  }

  /**
   * INCREMENTAL graph repair — link a bounded batch of claims that currently have NO
   * edges to their nearest neighbors. Unlike rebuildRelationships (which clears and
   * recomputes everything in one O(claims) pass), this fixes the graph a little at a
   * time, so it's safe to run on every idle beat even with a large Vault. No web — pure
   * local embedding search. Returns how many edges it added.
   */
  async linkUnlinked(limit = 25): Promise<number> {
    const linked = new Set<string>();
    for (const r of this.relationships.values()) {
      linked.add(r.from);
      linked.add(r.to);
    }
    const targets = [...this.claims.values()].filter((c) => !linked.has(c.id)).slice(0, limit);
    let added = 0;
    for (const c of targets) {
      // Reuse the stored vector (no re-embed) — fast, embedder-free.
      const hits = this.index.searchById(c.id, 6, 0.6);
      for (const h of hits) {
        if (h.payload.claimId === c.id || !this.claims.has(h.payload.claimId)) continue;
        const other = this.claims.get(h.payload.claimId)!;
        const before = this.relationships.size;
        this.addEdge(c.id, other.id, h.score >= 0.82 ? (polarityDiffers(c.statement, other.statement) ? "contradicts" : "corroborates") : "related");
        if (this.relationships.size > before) added++;
      }
    }
    return added;
  }

  /** True when some claims aren't in the semantic index (e.g. added while the embedder was
   *  down) — those can't be found as neighbors, so the graph stays sparse until re-indexed. */
  indexStale(): boolean {
    return this.index.size() < this.claims.size;
  }

  /** True when the graph clearly needs a repair: the index is out of sync with the
   *  claims, OR there are plenty of claims but no edges at all (the "0 links" state). */
  graphNeedsRepair(): boolean {
    return this.indexStale() || (this.claims.size >= 8 && this.relationships.size === 0);
  }

  /**
   * Re-embed and re-index EVERY claim in one batched pass — repairs an index that fell out
   * of sync with the claims (the root cause of a big Vault with 0 links: claims stored while
   * the embedder was unavailable are never indexed, so nothing links to them). Batched, so
   * it's one embed call, not thousands. Returns how many claims were re-indexed.
   */
  async reindex(): Promise<number> {
    const claims = [...this.claims.values()];
    this.index.clear();
    // Re-embed in BATCHES, not one giant call — a large Vault (thousands of claims) sent to
    // the embedder in a single request chokes/times out, which silently aborted the whole
    // repair and left the index empty (the real cause of a Vault stuck at 0 links). Each
    // batch is isolated so one flaky embed can't lose the rest.
    const BATCH = 100;
    for (let i = 0; i < claims.length; i += BATCH) {
      const chunk = claims.slice(i, i + BATCH);
      try {
        await this.index.addMany(chunk.map((c) => ({ id: c.id, text: c.statement, payload: { claimId: c.id } })));
      } catch {
        /* skip this batch; keep going so a transient embed failure doesn't abort the reindex */
      }
    }
    return this.index.size();
  }

  /**
   * One-shot graph repair: re-index all claims (fixing the sync gap), then rebuild every
   * relationship edge from scratch. This is the reliable fix for a Vault showing 0 links.
   * Heavier than the incremental linkUnlinked — meant for an explicit repair, not every beat.
   */
  async repairGraph(): Promise<{ indexed: number; links: number }> {
    const indexed = await this.reindex();
    const links = await this.rebuildRelationships();
    return { indexed, links };
  }

  /** How many claims currently have no graph edges — the graph's blind spots. */
  unlinkedClaimCount(): number {
    const linked = new Set<string>();
    for (const r of this.relationships.values()) {
      linked.add(r.from);
      linked.add(r.to);
    }
    let n = 0;
    for (const c of this.claims.values()) if (!linked.has(c.id)) n++;
    return n;
  }
  /**
   * A bounded subgraph for visualization: the most-connected claims (by edge
   * degree) and the edges among them. Keeps the explorer legible on a large Vault.
   */
  graph(maxNodes = 40): {
    nodes: {
      id: string;
      statement: string;
      epistemic: Epistemic;
      confidence: number;
      freshness: FreshnessClass;
      evidence?: string;
      sources: { title: string; url?: string; type: SourceType }[];
    }[];
    edges: { from: string; to: string; kind: RelationKind }[];
  } {
    const degree = new Map<string, number>();
    for (const r of this.relationships.values()) {
      degree.set(r.from, (degree.get(r.from) ?? 0) + 1);
      degree.set(r.to, (degree.get(r.to) ?? 0) + 1);
    }
    // Prefer the most-connected claims so the visible subgraph actually shows structure.
    const claims = [...this.claims.values()]
      .sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0) || b.confidence - a.confidence)
      .slice(0, maxNodes);
    const ids = new Set(claims.map((c) => c.id));
    return {
      nodes: claims.map((c) => ({
        id: c.id,
        statement: c.statement,
        epistemic: c.epistemic,
        confidence: c.confidence,
        freshness: c.freshness,
        evidence: c.evidence,
        sources: c.sourceIds
          .map((id) => this.sources.get(id))
          .filter((s): s is Source => !!s)
          .map((s) => ({ title: s.title, url: s.url, type: s.type })),
      })),
      edges: [...this.relationships.values()]
        .filter((r) => ids.has(r.from) && ids.has(r.to))
        .map((r) => ({ from: r.from, to: r.to, kind: r.kind })),
    };
  }
  /** Claims past their freshness horizon, stalest first — the re-verification queue. */
  staleClaims(atMs: number): Claim[] {
    return [...this.claims.values()].filter((c) => isStale(c, atMs)).sort((a, b) => a.lastVerified - b.lastVerified);
  }
  /** Mark a claim re-checked now (called after a re-verification mission runs). */
  touchVerified(id: string): void {
    const c = this.claims.get(id);
    if (c) {
      c.lastVerified = now();
      this.revise(c);
    }
  }

  /**
   * SELECTIVE FORGETTING — fade stale, weak, unused claims and prune the ones that have
   * decayed to pure noise, so signal stays high (roadmap mind-capability #5). This is a
   * mind letting go of what didn't matter, NOT deleting knowledge:
   *   - never touches validated / trusted / integrated tiers (graduated knowledge),
   *   - never touches claims cited by an understanding (protectedIds), in a contradiction,
   *     or younger than MIN_FORGET_AGE_MS,
   *   - only FADES claims already weak (< FADE_CONF_MAX) and past their freshness horizon,
   *   - only DELETES a faded claim once it's below PRUNE_FLOOR AND is an ISLAND (no graph
   *     edges) — anything connected to the rest of what he knows is kept,
   *   - deletes at most maxPrune per pass, lowest-confidence first, and preserves every
   *     Source (provenance is never lost).
   * Re-verification is the counterweight: a stale claim that still matters gets re-checked
   * and refreshed before it can fade away. Returns how much faded vs was forgotten.
   */
  forget(opts: { atMs: number; protectedIds?: Set<string>; maxPrune?: number }): { faded: number; forgotten: number } {
    const { atMs } = opts;
    const protectedIds = opts.protectedIds ?? new Set<string>();
    const maxPrune = opts.maxPrune ?? MAX_FORGET_PER_PASS;
    const inContradiction = new Set<string>();
    for (const c of this.contradictions.values()) {
      inContradiction.add(c.claimA);
      inContradiction.add(c.claimB);
    }
    const connected = new Set<string>();
    for (const r of this.relationships.values()) {
      connected.add(r.from);
      connected.add(r.to);
    }

    let faded = 0;
    const prunable: string[] = [];
    for (const claim of this.claims.values()) {
      if (claim.tier === "validated" || claim.tier === "trusted" || claim.tier === "integrated") continue;
      if (protectedIds.has(claim.id) || inContradiction.has(claim.id)) continue;
      if (atMs - claim.createdAt < MIN_FORGET_AGE_MS) continue; // never forget the recent
      if (!isStale(claim, atMs)) continue; // only what's past its horizon
      if (claim.confidence >= FADE_CONF_MAX) continue; // strong claims are kept
      claim.confidence = Math.max(0, claim.confidence * FADE_FACTOR);
      claim.epistemic = epistemicFor(claim.confidence, claim.epistemic === "disputed");
      this.revise(claim);
      faded++;
      if (claim.confidence < PRUNE_FLOOR && !connected.has(claim.id)) prunable.push(claim.id);
    }

    prunable.sort((a, b) => this.claims.get(a)!.confidence - this.claims.get(b)!.confidence);
    let forgotten = 0;
    for (const id of prunable.slice(0, maxPrune)) {
      this.claims.delete(id);
      this.index.remove(id);
      for (const [rid, r] of this.relationships) {
        if (r.from === id || r.to === id) this.relationships.delete(rid);
      }
      forgotten++;
    }
    return { faded, forgotten };
  }
  /**
   * Candidate pairs for a CROSS-DOMAIN INSIGHT: two claims whose meanings are ADJACENT —
   * in an analogy band, close but NOT near-duplicates — that nonetheless come from
   * DIFFERENT sources and use DIFFERENT words. That combination (similar idea, different
   * provenance, different vocabulary) is the shape of an analogy ACROSS domains rather
   * than a restatement of the same fact — the raw material for original insight. Ranked
   * by how squarely each pair sits in the analogy band (mid-similarity is most fertile).
   */
  async associationCandidates(opts?: {
    minScore?: number;
    maxScore?: number;
    sample?: number;
    limit?: number;
  }): Promise<{ a: Claim; b: Claim; score: number }[]> {
    const minScore = opts?.minScore ?? 0.45;
    const maxScore = opts?.maxScore ?? 0.85;
    const sample = opts?.sample ?? 24;
    const limit = opts?.limit ?? 8;
    const mid = (minScore + maxScore) / 2;
    const seeds = [...this.claims.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, sample);
    const seen = new Set<string>();
    const out: { a: Claim; b: Claim; score: number }[] = [];
    for (const seed of seeds) {
      let hits;
      try {
        hits = await this.index.search(seed.statement, 6, minScore);
      } catch {
        continue; // embedder unavailable — no analogies this pass
      }
      for (const h of hits) {
        if (h.payload.claimId === seed.id || h.score > maxScore) continue;
        const other = this.claims.get(h.payload.claimId);
        if (!other) continue;
        const key = [seed.id, other.id].sort().join("|");
        if (seen.has(key)) continue;
        if (seed.sourceIds.some((s) => other.sourceIds.includes(s))) continue; // same provenance ⇒ same domain
        if (lexicalOverlap(seed.statement, other.statement) > 0.3) continue; // same words ⇒ a restatement
        seen.add(key);
        out.push({ a: seed, b: other, score: h.score });
      }
    }
    return out.sort((x, y) => Math.abs(x.score - mid) - Math.abs(y.score - mid)).slice(0, limit);
  }

  counts(): { sources: number; claims: number; contradictions: number; links: number } {
    return { sources: this.sources.size, claims: this.claims.size, contradictions: this.contradictions.size, links: this.relationships.size };
  }
  snapshot(): VaultSnapshot {
    return {
      sources: [...this.sources.values()],
      claims: [...this.claims.values()],
      contradictions: [...this.contradictions.values()],
      relationships: [...this.relationships.values()],
      // Full snapshot INCLUDES the index (in-memory restore + tests need it). The DISK
      // persist strips it (see SableCore.persistAeon) because it's a rebuildable ~50 MB
      // cache that broke saving over IPC — it's re-embedded in the background on load.
      index: this.index.snapshot(),
    };
  }
}

/** Jaccard overlap of the meaningful words in two statements (0..1) — a restatement scores high. */
function lexicalOverlap(a: string, b: string): number {
  const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]+/g, "").split(/\s+/).filter((w) => w.length > 3));
  const wa = words(a);
  const wb = words(b);
  if (wa.size === 0 || wb.size === 0) return 0;
  let inter = 0;
  for (const w of wa) if (wb.has(w)) inter++;
  return inter / (wa.size + wb.size - inter);
}

/** Cheap polarity check for the contradiction first pass — does one statement negate where the other affirms? */
const NEGATION = /\b(not|no|never|none|isn't|aren't|wasn't|weren't|doesn't|don't|didn't|cannot|can't|won't|false|incorrect|untrue|fails?)\b/i;
function polarityDiffers(a: string, b: string): boolean {
  return NEGATION.test(a) !== NEGATION.test(b);
}

/** Autonomous research may not assert trusted/integrated belief (directive §21). */
function clampTier(tier: BeliefTier): BeliefTier {
  return tier === "trusted" || tier === "integrated" ? "validated" : tier;
}
