# Aeon — Sable's Brother Research Intelligence

> **Status: architecture proposal (no code written yet).** This is the design
> deliverable for the Research Intelligence Directive. It maps the target system
> onto Sable's *existing* seams, names the conflicts, and gates the major
> decisions for director approval before Phase 1.

**Aeon** is the Research Intelligence — the persistent *brother* mind whose job is
to answer *"What does Sable need to know that it does not currently know?"* Sable
stays focused on the user, reasoning, agents, and execution; Aeon continuously
discovers, investigates, verifies, and preserves knowledge, and reports what
matters.

Two intelligences, one ecosystem, **one shared substrate** (the local model, the
embedding engine, storage, the event bus). That shared substrate is the source of
every hard decision below.

---

## 0. How it fits the existing architecture (reuse map)

Sable already has most of the primitives Aeon needs. Aeon is a new *subsystem* in
`@sable/core` (framework-agnostic, zero Electron/DOM deps, same as everything
else), not a rewrite.

| Aeon needs | Already exists in Sable | Plan |
|---|---|---|
| Persistence | `StorageAdapter` (origin-independent file store) | New key-namespaces: `aeon:*`, `vault:*` |
| Semantic retrieval | `EmbeddingProvider` + `VectorStore` + `SemanticIndex` | Reused directly to index Vault claims/sources |
| Document chunking / RAG | `KnowledgeBase` (`rag/`) | Stays as the **user's** doc RAG; the Vault is separate (§2) |
| Background loop | `Scheduler` (30s fire loop), `Sentinel` (change-aware monitor) | Same pattern → `ResearchScheduler` |
| Notifications | `EventBus` + `TriggerRegistry` + toasts | New `RESEARCH_*` events → significance gate → toast |
| Web access | `NetProvider` (main-process `fetchUrl`/`webSearch`), `WebSearchTool`/`WebFetchTool` | Reused behind a research budget/permission |
| Permissioning | `PermissionManager` tiered policy | New scoped capability for autonomous research |
| Agents | `AgentRegistry`, `ResearchAgent` (already present!), `Orchestrator` | Evolve `ResearchAgent` into Aeon's mission executor |
| Confidence / provenance / contradiction | `MemorySystem` (confidence decay, contradiction supersession, provenance) | Same *ideas*, richer records, in the Vault |
| Self-development link | The Forge (SelfModifier, Deployer, AutoRepair) | Phase 6 — research findings feed engineering (§11) |

**The one thing that does not already exist and cannot be borrowed:** spare
compute. There is a single local model on a single machine. See §7 and the Open
Decisions.

---

## 1. Research Intelligence (Aeon) architecture

New module: `packages/core/src/research/`.

```
research/
  Aeon.ts              // the brother intelligence: identity, owns the loop + scheduler
  Mission.ts           // ResearchMission type, status/depth/priority enums
  MissionQueue.ts      // persisted priority queue
  ResearchScheduler.ts // idle-aware, budget-aware "should I run now?" logic
  ResearchRunner.ts    // executes ONE mission: plan→search→read→analyze→synthesize→store
  KnowledgeVault.ts    // structured world-knowledge store (§2)
  SourceRegistry.ts    // sources + quality scoring
  Provenance.ts        // claim↔source↔evidence, confidence, freshness (§5)
  Contradiction.ts     // contradiction records (Phase 4)
  ResearchReport.ts    // structured report type
  significance.ts      // "is this worth telling Sable?" (§6)
  tools.ts             // dispatch_research (Sable→Aeon) + Aeon's tool grants
  budget.ts            // token/time/search budgets + stopping conditions (§7)
```

**Aeon's identity** is a small, role-focused record (not a personality): *"I am
Aeon, the research intelligence responsible for expanding and maintaining Sable's
knowledge. I am Sable's brother, not Sable. I discover and verify; Sable decides
and acts."* Stored like the persona, Constitution-protected (Aeon can't rewrite
its own mandate), distinct from Sable's persona.

**The loop** (directive §3) lives in `ResearchRunner.execute(mission)`:
`select → plan → search → retrieve → read/extract → analyze → cross-check →
synthesize → assess confidence → store → detect gaps → generate follow-ups →
enqueue new missions`. Each stage emits an event; each is individually
fault-isolated (same discipline as the Orchestrator turn).

---

## 2. Knowledge Vault architecture

The Vault is **not** Sable's conversation memory and **not** the user-document
RAG `KnowledgeBase`. It is the world-knowledge store with provenance. Kept
separate on purpose (directive §18).

Record types (all persisted via `StorageAdapter`, semantically indexed via the
existing embedder where retrieval matters):

- **Source** — `{ id, url/ref, type, title, author, publishedAt, retrievedAt, qualityScore, hash }`
- **Claim** (extracted knowledge) — `{ id, statement, sourceIds[], evidence, confidence, status, freshnessClass, lastVerified, embedding }`
- **Synthesis** (derived knowledge) — `{ id, summary, claimIds[], confidence, missionId }`
- **Relationship** — `{ from, to, kind: concept→concept | cause→effect | tech→tech | theory→evidence | problem→solution }`
- **Contradiction** — `{ id, claimA, claimB, evidenceA, evidenceB, assessment, status }`
- **OpenQuestion** — `{ id, question, originMissionId, priority, status }`
- **ResearchHistory** — the missions/searches/investigations trail

Two indexes: a **semantic index** (embeddings, for "what do we know about X?") and
a **structural index** (by source, by relationship, by freshness — plain maps for
graph-ish traversal). A full knowledge graph is Phase 5; Phase 1 ships flat
records + the semantic index.

**Belief tiers** are explicit (directive §21): every Claim carries a `status` of
`DISCOVERED → PROCESSED → VALIDATED → TRUSTED → INTEGRATED`, and a separate
epistemic label `KNOWN | LIKELY | POSSIBLE | UNCERTAIN | DISPUTED | UNKNOWN`.
**Autonomous research never auto-promotes to TRUSTED/INTEGRATED** — only Sable (or
the owner) integrates. Discovery ≠ belief.

---

## 3. Research Mission architecture

```ts
interface ResearchMission {
  id: string;
  objective: string;
  question: string;
  secondaryQuestions?: string[];
  origin: "owner" | "sable" | "aeon" | "gap" | "contradiction";
  priority: number;              // dynamic (§14 of directive)
  depth: 1 | 2 | 3 | 4 | 5;      // quick → extended project
  scope?: string; constraints?: string;
  requiredEvidence?: { minSources: number; minQuality: number };
  status: "queued" | "planning" | "researching" | "synthesizing"
        | "blocked" | "done" | "needs_review" | "abandoned";
  sourceIds: string[]; findingIds: string[]; contradictionIds: string[];
  confidence?: number; budget: ResearchBudget; stoppedReason?: string;
  relatedMissionIds?: string[]; createdAt: number; updatedAt: number;
}
```

Missions come from four places: the **owner**, **Sable** (via `dispatch_research`,
directive §13), **Aeon itself** (follow-up questions / gap detection, §6), and
**contradiction/freshness** triggers. All land in the `MissionQueue`.

---

## 4. Research Scheduler architecture

Not `while(true)` (directive §4). A gated tick, modeled on the existing
`Scheduler`/`Sentinel`:

```
tick():
  if user is interacting or Sable is mid-turn → yield, sleep
  if budget window exhausted → sleep
  pick highest-value mission by score(priority, novelty, urgency,
      knowledge-gap, freshness-debt, user-interest, cost, diminishing-returns)
  if best score < threshold → sleep (nothing worth doing)
  else run ONE mission step, persist, maybe enqueue follow-ups, reschedule
```

**Interactivity is sacred, but Aeon is always working (D2).** Aeon runs
continuously — not idle-only — yet always at lower priority: a live Sable turn
**preempts** Aeon's model access, and under sustained contention Aeon is throttled
to a **~30/70 duty-cycle split** (configurable) so Sable stays responsive. When
Sable is idle, Aeon may use more. The single Ollama instance serializes requests;
the scheduler enforces the split by rate-limiting Aeon's share of model time.

---

## 5. Evidence / Provenance architecture (non-negotiable, directive §8)

Every Claim is traceable: `claim → sourceIds → evidence spans → supporting/
contradicting sources → confidence → lastVerified`. Confidence is a function of
**source quality** (§9), **source agreement**, **recency vs freshness class**
(§11), and **independent corroboration**. Sable can always answer *"why do we
believe this?"* and *"how sure are we?"* — never a bare AI-generated assertion.
Reuses the confidence/provenance machinery already proven in `MemorySystem`, with
richer records.

---

## 6. Sable ↔ Aeon communication

- **Sable → Aeon:** a `dispatch_research` tool creates a mission and returns a
  mission id immediately (fire-and-forget); Sable keeps talking to the user.
- **Aeon → Sable:** completed/important findings pass a **significance gate**
  (directive §12) — only discoveries that affect a current task, fill an important
  gap, contradict trusted knowledge, or introduce a major concept emit a
  `RESEARCH_FINDING` event → toast/notification. Routine findings stay silent in
  the Vault. Reuses `EventBus` + `TriggerRegistry` + toasts.
- **Retrieval:** Sable reads the Vault through a `query_knowledge_vault` tool
  (returns claims **with provenance and confidence**, not bare text).

New events: `RESEARCH_MISSION_CREATED`, `RESEARCH_STARTED`, `RESEARCH_FINDING`,
`RESEARCH_COMPLETED`, `RESEARCH_CONTRADICTION`, `RESEARCH_BLOCKED` (added to the
shared `SableEventType` union; auto-surfaced in the owner **Terminal**).

---

## 7. Resource management (the crux)

One machine, one local model. Aeon must be resource-aware (directive §24–25):
- **Budgets** per mission and per rolling window: max tokens, max searches, max
  wall-clock, max depth.
- **Stopping conditions**, explicitly recorded: question answered w/ adequate
  evidence · enough quality sources · confidence threshold · diminishing returns ·
  budget exhausted · contradiction needs human review · insufficient evidence.
- **Idle-first scheduling** (§4) so background research never competes with a live
  conversation.
- **Dedup**: never re-run a mission whose question is already answered fresh.

---

## 8. Security / permission boundaries

- Aeon is autonomous **within bounds** — it does not get unrestricted access
  because it is autonomous (directive §19). It reads/writes only the Vault and
  calls only its **granted research tools**.
- New permission scope(s): `RESEARCH_WEB` (external search/fetch, budgeted) and
  `RESEARCH_READ`/`RESEARCH_WRITE` (Vault). All auto-granted for Aeon (D3: as
  autonomous as Sable) — but **bounded**: `RESEARCH_WEB` is rate-limited and
  budgeted, Vault access is Aeon's own local store.
- **Egress discipline** carries over: research web calls route through the
  main-process `NetProvider`, are rate-limited and budgeted, and **never send user
  data outward** (only research queries derived from the mission). Autonomy within
  bounds, not a blank check.
- Aeon's mandate is Constitution-protected; it cannot self-promote knowledge to
  TRUSTED, cannot touch Sable's code (that's the Forge, owner-gated), and cannot
  widen its own permissions.

---

## 9. Conflicts with the existing design

1. **Compute contention (major).** Sable and Aeon share one local model. Naïve
   background research would make Sable laggy again. → Resolved by idle-first
   scheduling + budgets, but the *policy* is a director decision (D2).
2. **`ResearchAgent` already exists** as a simple Sable agent. → Evolve it into
   Aeon's `ResearchRunner`; keep a thin Sable-side agent that just dispatches. Low
   risk.
3. **Vault vs `KnowledgeBase` (RAG).** Both use the embedding engine and could be
   confused. → Explicit separation: `KnowledgeBase` = *user's* documents; Vault =
   *world* knowledge w/ provenance. Shared engine, distinct stores/APIs.
4. **Memory vs Vault.** Directive demands separation; Sable's `MemorySystem` is
   user/interaction memory. → Clean addition, no collapse. Cross-links allowed.
5. **Autonomy vs privacy/cost.** Autonomous web research spends money/CPU and
   touches the network. → Off-by-default autonomous mode + budgets (D3).
6. **Process placement.** Long-running background work in the renderer is not
   ideal long-term. → Phase 1 in-core (where `SableCore` lives) behind the
   scheduler; note a future move to a main-process worker. Not blocking.

None are dealbreakers; #1, #2(policy), and #5 want your sign-off.

---

## 10. Phase 1 implementation plan (smallest version that sets the architecture)

Ships the directive's Phase 1 exactly — mission → research → sources → synthesis →
store → report to Sable. **No autonomous scheduler yet** (Phase 3), no
contradiction/freshness (Phase 4).

1. `research/` module scaffold + `SableEventType` additions.
2. `ResearchMission` + `MissionQueue` (persisted).
3. `KnowledgeVault` skeleton: `Source` + `Claim`/`Finding` records with provenance
   + confidence + belief-tier, persisted, semantically indexed via the existing
   embedder.
4. `ResearchRunner.execute(mission)`: uses existing `WebSearchTool`/`WebFetchTool`
   (budgeted) → collect sources → LLM synthesis with **cited** findings → store in
   Vault w/ provenance → emit `ResearchReport`.
5. `dispatch_research` tool (owner + Sable) → creates a mission, runs it, and on
   completion emits `RESEARCH_COMPLETED` → toast + Terminal line.
6. `query_knowledge_vault` tool so Sable can answer from the Vault with provenance.
7. Owner-only **Research** view (like Terminal): missions, reports, Vault browser.
   (Optional in P1; small.)
8. Tests throughout (mission lifecycle, Vault persistence + provenance, budget
   stop conditions, significance gate).

Explicitly **deferred**: autonomous scheduling, follow-up auto-generation,
contradiction detection, freshness re-verification, knowledge graph, specialized
sub-agents, self-development integration.

---

## 11. Future evolution roadmap

- **P2 — Pipeline:** ✅ LLM query planning, a dedicated extraction pass
  (evidence-bearing claims), cited synthesis, and richer reports (open questions
  + recommended next research). All model steps degrade gracefully with no model.
- **P3 — Autonomous:** ✅ the `ResearchScheduler` runs Aeon behind Sable
  (hard-yields to any live turn, cooldown + per-window budget = the 30/70 knob),
  follow-up missions auto-generated from reports' open questions (generation-
  capped + deduped), owner master switch. Knowledge-gap detection is the reactive
  half — deferred with the richer intelligence in P4.
- **P4 — Knowledge intelligence:** ✅ contradiction detection (model-free polarity
  first pass → recorded Contradiction, both claims disputed), confidence
  calibration (same-polarity near-duplicates corroborate: merge sources, raise
  confidence), freshness horizons per class + re-verification (the scheduler
  re-checks the stalest claim when the queue is dry — "new information comes out
  every day"). Relationships/knowledge-graph deferred to P5.
- **P5 — Deep research:** ✅ knowledge graph (typed edges over claims — related /
  corroborates / contradicts — traversed on every query), depth-scaled deep-research
  projects (a depth-5 seed becomes a bounded multi-level investigation), and
  domain-tuned methodology (academic / technical / news). A visual graph explorer
  is the remaining polish.
- **P6 — Evolutionary:** ◐ the research→engineering BRIDGE is in — Aeon researches a
  capability gap and produces an ADVISORY, cited improvement proposal (propose_improvement).
  It never touches code; implementing one remains the owner's decision through the
  owner-gated Forge (self_modify), unchanged. Autonomous research informs
  engineering; it does not authorize it. The auto-benchmark/integrate loop is future.

---

## Director decisions (approved 2026-08-11)

- **Name / framing:** **Aeon**, Sable's **brother** intelligence.
- **D2 — Compute:** Aeon runs **continuously alongside Sable**, always at **lower
  priority** — a live Sable turn preempts Aeon. When the machine can't sustain
  both, fall back to a **~30 (Aeon) / 70 (Sable) duty-cycle split** (configurable).
  Not idle-only: Aeon is always working, just always behind Sable. *(Enforced by
  the `ResearchScheduler` in Phase 3; §4/§7 updated to match.)*
- **D3 — Autonomy:** Aeon is **as autonomous as Sable**, including
  self-initiated web research. Its purpose is to make Sable's job smoother. Still
  **resource-aware and budgeted**, still egress-safe (routes through the
  main-process `NetProvider`, never sends user data out) — autonomy within bounds,
  not a blank check. No off-by-default gate.
- **D4 — Phase 1:** build as scoped (§10).

§4, §7, and §8 below reflect these decisions.
