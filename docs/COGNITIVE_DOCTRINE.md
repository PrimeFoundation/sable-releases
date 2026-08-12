# Cognitive Doctrine — implementation map

How the cognitive-enhancement doctrine was integrated into the EXISTING architecture
(no new subsystems where a directive or a small extension sufficed). Sable's identity,
Aeon's authority, Guardians, permissions, provenance, and belief tiers are all preserved —
this made Sable better at *thinking*, not a different system.

## Phase 1 — Cognitive behavior (the contract is set by the architecture, not guessed)
- `CognitiveRouter.classifyTurn()` — deterministic per-turn classification: complexity
  (→ model tier), initiative, consequential, and (never on simple turns) reasoning /
  decision / adversarial.
- `cognitiveDirective(plan)` assembles only the applicable compact directives; the
  Orchestrator injects them and routes the model tier via `ModelProvider.preferredModel()`:
  - INITIATIVE — deliver, don't punt the method decision back (§1–4).
  - REASON — model the problem, seek info only when it could change the conclusion, deliver
    conclusion + reasoning + honest uncertainty + next step, no monologue (§3, §4, §6, §22).
  - DECIDE — weigh options by benefit/cost/risk/reversibility against the OWNER's goals; recommend
    one; consequential actions still require permission (§14, §15).
  - CHALLENGE — try to break the leading conclusion before committing (§8).
- Simple turns stay simple; consequential actions never get the "just do it" push.

## Phase 2 — Evidence discipline
- Retrieved knowledge carries Aeon's per-claim `[epistemic, N% confident]` (and understanding
  confidence); the grounding header tells Sable to REFLECT that strength and flag weak/disputed
  support instead of smoothing it into certainty (§9, §10, §11). Reuses Aeon's existing
  confidence/epistemic/belief-tier system — no second belief architecture.
- Hypothesis competition (§7) is served by the CHALLENGE directive + Aeon's existing hypothesis
  formation / contradiction / corroboration machinery — not a new critic agent (§2).

## Phase 3 — Decision & post-action recovery
- Decision/consequence/reversibility framing = the Phase-1 DECIDE directive, above the
  unchanged Guardians/permission layer (model recommends; the deterministic system decides).
- A failed tool now instructs: update the approach, do NOT repeat the same call — answer from
  reasoning or try a genuinely different tool/parameters (§17). No retry-loops, no dead-ending.

## Phase 4 — Metacognition
- `ToolRegistry` tracks per-tool success/failure when a tool is CHOSEN (a mis-shaped call is a
  failed choice; permission-gating is not). `reliability()` / `SableCore.toolReliability()`
  surface the worst tools; Systems flags a tool failing >50% over enough calls (§18) — real
  signal for future tool-selection and the owner-gated Forge.

## Phase 5 — Self-evolution (deliberate boundary)
The doctrine (§27 P5) says self-improvement should follow from *evidence of actual
shortcomings*, "not because self-improvement sounds intelligent." So Phase 5 is **evidence,
not automation**:

- The metacognitive evidence (tool reliability, the Systems shortcoming flag) is *available*
  to the owner-gated Forge, which already exists and already requires the owner's explicit
  permission + isolated-branch validation to change any code.
- Self-modification is deliberately **NOT auto-triggered from metrics.** Wiring the Forge to
  fire on a failure rate would violate owner sovereignty (§12) and the doctrine's own caution.
  Sable surfaces the shortcoming; the owner decides whether the Forge acts on it.

This boundary is intentional and was flagged to the owner rather than crossed silently.

## What was deliberately NOT built (per §26, "no architecture for architecture's sake")
- No second confidence/belief system (uses Aeon's).
- No Aeon "critic agent" (§2 — adversarial reasoning is Sable's own discipline).
- No literal 6-level enum (§5 is conceptual — booleans + tier do the work).
- No auto self-modification loop (§27 P5 — owner-gated, evidence-informed only).
