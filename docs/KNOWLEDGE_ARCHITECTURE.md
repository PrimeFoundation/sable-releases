# Sable ⇄ Aeon Knowledge Architecture

**Status:** recommendation for owner review (not yet implemented).
**Goal:** Sable = conversational intelligence/interface; Aeon = continuously-evolving
institutional knowledge. Smallest practical data duplication, strongest knowledge
integrity, least strain on Aeon's (web-research) budget.

---

## TL;DR — the recommendation

**Don't copy Aeon's knowledge into Sable. Reference it, and route to it.**

Two components carry almost all the value:

1. **A Knowledge Router** in front of research — before Sable triggers any *new web
   research*, check whether existing knowledge (Sable's own memory + Aeon's Vault) already
   answers the question with enough coverage, confidence, and freshness. This is what
   actually saves Aeon's budget.
2. **Reference-based recall** — Sable remembers *pointers* to the Aeon knowledge she has
   used (claim/understanding id + the version she last saw), never copies. On recall she
   resolves the pointer against Aeon's live Vault, so she gets current confidence,
   provenance, freshness, and revisions for free.

Everything else (freshness, "Aeon pushes updates", provenance) falls out of these two for
almost no cost — *because Sable and Aeon share a process today.*

---

## Why this beats copying (the co-residence insight)

Sable and Aeon both live inside `SableCore` (same process, same memory). So:

| Concern | Copy Aeon's knowledge into Sable | **Reference it (recommended)** |
|---|---|---|
| Latency | Recall already local either way | Local resolve — same |
| Budget/tokens | Copying saves nothing (recall is already free; only **web research** costs) | Router avoids needless research — the real saving |
| Storage | Duplicates 1000s of claims | A few bytes per reference |
| Duplication | High, and drifts | None — one source of truth |
| Staleness | Copy silently rots | Resolve is always current; stale = `seenVersion < currentVersion`, one compare |
| "Aeon pushes updates" | Must build propagation | **Free** — a pointer always reads the latest |
| Provenance | Must copy + keep in sync | **Free** — reading Aeon's actual record |

Copying only becomes worthwhile if Aeon later moves **out of process** (separate
worker/daemon/remote). We design the seam for that now (an `AeonClient` interface) but do
not pay the copy/cache/sync cost until the topology actually demands it.

---

## The architecture (4 roles, mostly already present)

```
 ┌────────────┐   question   ┌──────────────┐   "need new knowledge?"   ┌──────────────┐
 │  SABLE     │─────────────▶│   ROUTER     │──────────────────────────▶│   AEON       │
 │ interface  │◀─────────────│ answer? ask? │◀──────────────────────────│ Vault +研究  │
 └────────────┘   answer     └──────┬───────┘        knowledge           └──────┬───────┘
        │                           │ resolves references                      │ revises,
        │  references (ids+version) │                                          │ re-verifies
        └───────────────────────────┴──────────────────────────────────────────┘
                         (same process today → resolve is a local call)
```

1. **Sable — Perception & Interaction.** Unchanged. Talks to the user, decides a turn
   needs knowledge. Holds *references*, not a knowledge base.
2. **Router — Reasoning.** Given the question, scores existing coverage and decides:
   **answer locally** (Sable memory or Aeon Vault has it, fresh + confident enough) ·
   **ask Aeon to research** (gap, stale, or low confidence) · **(future) external**. This
   formalizes today's coarse `maybeHandGapToAeon`.
3. **Aeon — Knowledge & Research.** Already the authority: claims with provenance,
   confidence, epistemic tier, freshness horizon, `lastVerified`, relationships,
   contradictions, and consolidated understandings. Continuously researches, re-verifies,
   consolidates, forgets. Adds an explicit **version** per claim (below).
4. **Sync — References, not copies.** Sable persists lightweight *knowledge references* to
   the Aeon items she has used. On recall she resolves them live; on version drift she
   refreshes and can re-surface ("earlier I told you X; Aeon has since revised it").

---

## What already exists (build on, don't rebuild)

- **`SableCore.retrieve()`** already merges Aeon's understandings + Vault claims + Sable's
  document KnowledgeBase by score — this is the recall path.
- **`maybeHandGapToAeon()`** already hands unanswerable owner questions to Aeon — the
  coarse seed of the Router.
- **`KnowledgeVault`** already has confidence, belief tiers, freshness horizons,
  re-verification, contradictions, relationships, and provenance.
- **Belief graduation** (validated → trusted → integrated) already exists — it becomes the
  *presentation policy* (below).
- **`MemorySystem` + `MemoryReflector`** already learn per-user facts across sessions — the
  home for Sable's *own* (non-Aeon) memory; references live beside it, clearly separated.

So most of the four roles are present; the genuinely new work is the **Router**, **claim
versioning**, and the **reference store**.

---

## Presentation policy (your "becomes her own, but re-check to assert")

Sable may speak Aeon-derived knowledge *fluently*, as things she knows — but provenance is
preserved internally so she never launders stale research into unsourced fact. Tie it to
the belief tier the reference resolves to:

- **integrated / trusted** (you graduated it): assert plainly, no hedging.
- **validated**: state it, attributable to Aeon on demand; refresh if past freshness.
- **stale or low-confidence**: re-check with Aeon (local, cheap) *before* asserting as fact
  — your "cache for speed, re-check to assert."

This makes "becomes her own knowledge" and "re-check to assert" the same mechanism, keyed
by confidence/freshness/tier rather than a hard either/or.

---

## Components to implement (phased)

**Phase A — versioning + reference store (foundation)**
1. `Claim.version` (monotonic; bump on reconcile / re-verify / confidence change). Makes
   "has Aeon revised this?" an O(1) compare. `lastVerified` already gives a weaker signal.
2. `KnowledgeRef { kind: claim|understanding, id, seenVersion, seenAt, uses }` — a small
   per-Sable, persisted store. **No claim text copied.**
3. `resolveRef(ref)` → live `{ statement, confidence, sources, verifiedAt, version, tier,
   stale }` from Aeon's Vault. `stale = ref.seenVersion < current.version`.

**Phase B — the Router (the budget saver)**
4. `KnowledgeRouter.route(question)` → `{ decision: answer-local | research | external,
   evidence }`. Scores local coverage = relevance × confidence × freshness over Aeon's
   Vault/understandings + Sable's memory. Only `research` dispatches web work. Replaces the
   regex heuristic in `maybeHandGapToAeon`.
5. Answered-question memory: normalize owner questions → last outcome/refs, so a repeat
   doesn't re-trigger research (Aeon already dedups its *own* missions; extend to owner Qs).

**Phase C — freshness & revision propagation**
6. On resolve, if `stale`, refresh the ref and (if the item was recently surfaced to the
   user) let Sable note the revision. Because refs are pointers, this is detection + a UI
   nudge, not data copying.
7. Optional: Aeon emits `KNOWLEDGE_REVISED {claimId, version}`; Sable invalidates matching
   refs eagerly instead of lazily. Pure optimization — correctness holds without it.

**Phase D — future-proof the topology**
8. DONE — `AeonClient` interface wraps resolve/route/dispatch. In-process today (`InProcessAeonClient`).
   If Aeon moves to a worker/daemon/remote later, only this implementation changes — and
   *then* a value-cache with TTL + push becomes worth its complexity (references become
   network calls). Don't pay that cost until the process boundary is real.

---

## Failure handling & edge cases

- **Aeon unavailable / no embedder:** Router falls back to Sable's own memory, then to an
  honest "I don't know yet" — never fabrication. (Matches existing graceful-degradation.)
- **Dangling reference** (claim forgotten/pruned by Aeon): resolve returns "gone" → drop
  the ref silently; Sable re-routes as a fresh question if asked again.
- **Contradiction:** if a ref resolves to a claim now marked `disputed`, Sable surfaces the
  disagreement rather than asserting — she and Aeon are *allowed to disagree*.
- **Runaway refs:** cap + LRU by `uses`/recency; references are cheap but not unbounded.

---

## Why this is the superior architecture

- **Least duplication:** one source of truth; Sable stores pointers, not knowledge.
- **Strongest integrity:** provenance, confidence, freshness, version are always read from
  Aeon's live record — they cannot silently drift.
- **Least strain on Aeon:** the Router prevents needless *web research* (the only scarce
  resource), which is the actual goal — not avoiding free local recalls.
- **Cheapest sync:** "push updates" and staleness reduce to an integer compare on a pointer.
- **Scales:** reference store grows in bytes, not megabytes; no N×M copy fan-out.
- **Future-ready:** the `AeonClient` seam lets Aeon become a separate service later without
  touching Sable, and only then do we add the heavier cache that copying would need today.

**Net:** keep Aeon the single evolving source of truth; make Sable *reference and route*
rather than *copy and sync*. It's both the most efficient and the highest-integrity design,
and it's less to build than a replicated cache — because they already share a process.
