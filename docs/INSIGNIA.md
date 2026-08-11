# Sable — Insignia & Activity HUD Architecture Plan

**Status:** PLAN / PROPOSAL. No major UI rewrite has been done. This is the
inspect-first deliverable; implementation waits for the owner's approval. Goal: a
*living* visual identity that reflects Sable's **real** state — never decorative
animation, never faked activity.

---

## 0. What already exists (so we evolve, not rewrite)

| Piece | Exists today | Where |
|---|---|---|
| Central insignia | `SablePresence` — diamond `SableMark` + glow + 2 rings | `components/SablePresence.tsx` |
| Presence states | `idle` / `listening` / `speaking` (CSS-driven) | same + `styles/global.css` (`breathe`, `ping`) |
| Event backbone | `sable.events.onAny(e)` — **~40 typed events** + `traceId` | `EventBus`, `types/events.ts` |
| Activity stream | `ActivityItem[]` already built from events | `state/useSable.ts:873` |
| Status panel | `RightCore` (Core/Model/Memory/Tools/Agents/Tasks/System) | `components/RightCore.tsx` |
| Voice state | `speaking` / `voiceMode` drive `presence` | `App.tsx:134` |
| Brand mark | `SableMark` (crimson diamond/chevron) — already a visual identity | `components/icons.tsx` |
| Theming | CSS custom props, crimson palette, `--ease` | `styles/global.css` |

**The event nervous system already flows.** The work is: (1) evolve `SablePresence`
from 3 voice states into a real **visual state machine**, (2) add **dynamic activity
panels** driven by the same events, (3) a small **event→visual mapper**. Almost
entirely additive; low risk to existing UI.

## 1. Design principles (from the reference images, not their assets)

Central technological insignia · concentric geometry · restrained motion ·
information-only-when-relevant · technical typography · dark/precise/alive. Target:
*advanced AI laboratory*, not *spaceship cockpit*. Sable's own identity — no
JARVIS/Stark/cyberpunk copying. The crimson diamond `SableMark` stays the anchor.

## 2. Visual state model

A single **VisualState** derived from real app state — the insignia is a state
machine, not a pile of animations.

```
IDLE  LISTENING  THINKING  SPEAKING  RESEARCHING  EXECUTING  MEMORY  VAULT
FORGE  GUARDIANS  WAITING  SUCCESS  WARNING  ERROR  RECOVERY  LOCKDOWN
```

**Derivation is deterministic and priority-ordered** (highest wins, so the insignia
never lies):

```
LOCKDOWN/RECOVERY (Guardians)              ← security state (top priority)
  ▶ ERROR/WARNING                          ← ERROR event / degraded health
    ▶ SPEAKING / LISTENING                 ← active user voice interaction
      ▶ THINKING                           ← MODEL_REQUEST open (no response yet)
        ▶ EXECUTING (TOOL) / FORGE         ← TOOL_STARTED / SELF_MOD_* / DEPLOY_*
          ▶ RESEARCHING                    ← RESEARCH_STARTED..COMPLETED
            ▶ MEMORY / VAULT               ← MEMORY_* / KNOWLEDGE_* pulse
              ▶ IDLE                       ← nothing active
```

Each source is a **real event or status**, so "RESEARCHING" only shows while a
research mission is actually open, etc. No synthetic activity.

## 3. Event model (reuse — invent nothing)

Subscribe the visual layer to the **existing** `sable.events` bus. Direct mapping:

| Visual state | Driven by (existing `SableEventType`) |
|---|---|
| THINKING | `MODEL_REQUEST` → until `MODEL_RESPONSE` |
| SPEAKING/LISTENING | existing `speaking`/`voiceMode` (+ optional `MODEL_DELTA` cadence) |
| EXECUTING | `TOOL_STARTED` → `TOOL_COMPLETED`/`TOOL_FAILED` |
| RESEARCHING | `RESEARCH_STARTED`/`RESEARCH_PROGRESS`/`RESEARCH_FINDING` → `RESEARCH_COMPLETED` |
| MEMORY | `MEMORY_RETRIEVED`/`MEMORY_STORED` |
| VAULT | `KNOWLEDGE_RETRIEVED` (+ Aeon vault access) |
| FORGE | `SELF_MOD_*`, `DEPLOY_*` |
| GUARDIANS/RECOVERY/LOCKDOWN | future `guardians:state` (until then: `SENTINEL_*`, `AUTO_REPAIR_*`, safe-mode) |
| SUCCESS/WARNING/ERROR | `TASK_COMPLETED` / `SENTINEL_ISSUE` / `ERROR` |

`traceId` already correlates a turn's events → clean grouping for panels. When
Guardians lands, it emits `guardians:state`; the mapper gets one new case.

## 4. Component architecture (modular subsystem, not buried in views)

```
useVisualState()  ── subscribes to sable.events + status; derives VisualState + active activities
      │
      ├─▶ <Insignia state={visualState} amplitude={voiceLevel} />   (evolved SablePresence)
      │
      ├─▶ <ActivityLayer activities={active} />                     (panel manager)
      │        └─ <ActivityPanel kind=research|memory|forge|guardians|voice|cognition />
      │
      └─▶ <ConnectionLines core⇄activePanels />                     (subtle, optional)
```

- `useVisualState` — the single mapper hook (pure reducer over events → state +
  `Activity[]`). One place owns the logic; views stay dumb.
- `Insignia` — evolves `SablePresence`: same `SableMark` anchor, adds concentric
  geometry + per-state motion; keeps CSS-transform animation (GPU-friendly).
- `ActivityLayer` / `ActivityPanel` — floating HUD panels with a lifecycle.
- `ConnectionLines` — subtle core⇄panel link; off by default, easily disabled.
- Accessibility layer — every state also exposed as text + `aria-label` + `role`
  status (never color-only).

## 5. Activity panel lifecycle

```
INACTIVE → TRIGGERED (event) → APPEARING → ACTIVE → COMPLETING (done event) → FADING → HIDDEN
```

- A panel appears only while its activity is live; auto-fades on the completion
  event (or a timeout guard). Never permanently visible.
- Content is **real**: e.g. RESEARCH → sources/claims/status/progress pulled from
  `RESEARCH_PROGRESS` payloads (already emitted).
- **Priority + cap:** show at most N panels (e.g. 3); an `activityPriority` orders
  them: CRITICAL security ▶ active voice/cognition ▶ Forge/Research/Memory ▶
  background (collapses to a subtle indicator). No twenty-panel clutter.

## 6. Animation language (restrained, meaningful)

| State | Motion |
|---|---|
| IDLE | slow breathe (existing) |
| LISTENING | steady glow, subtle inward draw on audio |
| THINKING | inner geometry accelerates, particles flow *inward* |
| SPEAKING | outward pulse to voice amplitude (evolve current pulse) |
| RESEARCHING | outer ring segments activate |
| EXECUTING/FORGE | directional path from core to the active panel |
| MEMORY/VAULT | dedicated inner layer glows |
| GUARDIANS | distinct security ring — subtle NORMAL, unmistakable LOCKDOWN |
| ERROR/WARNING | state shift without alarm-spam; RECOVERY = restoring motion |

Routine activity stays subtle; security/error states are visually distinct so the
user *instantly* reads "she's protecting herself" vs "she's thinking."

## 7. Performance strategy (critical)

- **CSS transforms/opacity only** for steady-state motion (GPU compositor; no layout
  thrash). No per-frame canvas redraw for idle/breathe.
- Reserve `<canvas>`/`requestAnimationFrame` for at most the voice-amplitude ring,
  throttled and **paused when hidden** (`document.hidden` / `IntersectionObserver`).
- The mapper is an **event reducer**, not a poll — no continuous computation.
- Hard caps: ≤ N concurrent panels; no particle systems by default.
- **Graceful degradation:** a `reduce-motion` / low-power mode drops to static
  state + color/label only. Respect `prefers-reduced-motion`.
- Budget: the HUD must not measurably affect model/voice/UI responsiveness — a perf
  check is part of the acceptance gate.

## 8. Responsive strategy

- Insignia sized in relative units; remains balanced at 1280×720 → 4K.
- Panels use a flow/anchor layout that reflows by viewport; never cover core
  controls (composer, nav, titlebar) — defined safe zones.
- Test matrix: 1280×720, 1920×1080, 2560×1440, 4K (the browser tools can drive
  these viewport sizes for verification).

## 9. Accessibility

Visual is never the sole channel: each state has text + `aria-live` status; panels
are readable, keyboard-reachable if interactive; not color-only (shape/label too).

## 10. Interaction (optional, non-mandatory)

Panels *may* be clickable → jump to the relevant view (Research→ResearchView,
Guardians→security dashboard, Forge→build, Voice→voice controls). The HUD works
fully passively; clicking is a shortcut, never required.

## 11. Phased implementation plan (maps to the directive)

| Stage | Deliverable |
|---|---|
| **1** | Extract `useVisualState` mapper; refactor voice pulse into it (behavior-identical) |
| **2** | Evolve `SablePresence`→`Insignia` (concentric geometry, per-state motion) |
| **3** | `ActivityLayer` + `ActivityPanel` + lifecycle (start with Research, which already streams progress) |
| **4** | Wire remaining panels to real events (Memory/Vault/Forge/Cognition/Voice) |
| **5** | Subsystem visual states + priority/cap |
| **6** | Guardians visual state (after Guardians emits `guardians:state`) |
| **7** | Performance pass (hidden-pause, reduce-motion, budget check) |
| **8** | Responsive pass across the resolution matrix |

**Recommended first increment:** Stage 1 + 2 — the mapper + evolved insignia, with
voice behavior unchanged — plus the **Research panel** (Stage 3, partial) since
`RESEARCH_PROGRESS` already carries sources/claims/status. That proves the whole
pattern end-to-end (real event → visual state → live panel → auto-fade) on one
subsystem before scaling to the rest. Fully additive; the current UI keeps working.

## 12. Dependencies & sequencing note

- Guardians visual state (Stage 6) depends on Guardians emitting `guardians:state`
  (see `docs/GUARDIANS.md`). Everything else is independent and can proceed now.
- No new runtime dependency required — this is React + CSS + the existing EventBus.

---

*Awaiting the owner's approval before Stage 2+ implementation begins. Stage 1 (the
mapper refactor) is low-risk and behavior-preserving if you want to greenlight just
that first.*
