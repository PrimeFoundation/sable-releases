# Temporal Agency — Architecture Assessment & Status

**Goal (long-term):** Sable carries an owner's intention across time — understands it,
preserves it, waits for the right trigger, *re-evaluates current context*, allocates
appropriate cognition, uses tools/Aeon when justified, respects Guardians, verifies,
learns, and interrupts only when it matters. J.A.R.V.I.S. is a *capability* benchmark,
not Sable's identity.

## Finding: the temporal spine already exists

Sable already has a coherent temporal-intent capability. This was **not** a new subsystem;
it was an extension of what was there.

| Doctrine concept | Already in Sable | File |
| --- | --- | --- |
| Scheduled/recurring intent | `Scheduler` (once / interval / daily) + host timer (30s) | `tasks/Scheduler.ts` |
| Time triggers **cognition**, not replay | fired task runs a fresh `orchestrator.runTurn` — re-evaluates state | `SableCore.fireDueTasks` |
| Cognitive allocation at execution | Orchestrator's cognitive routing (light/strong, `[REASON]`/`[DECIDE]`) already applies to scheduled turns | `Orchestrator` / `CognitiveRouter` |
| Event / conditional intent | `TriggerRegistry` — "when X happens, notify" (notify-only, cooldown, safe by construction) | `tasks/TriggerRegistry.ts` |
| Authority = Guardians, not "it was scheduled" | scheduled turn's tools are gated identically to a live turn | Guardians / permissions |
| Natural-language creation | LLM fills the `schedule_task` tool args from plain speech | `tasks/schedulerTool.ts` |
| Persistence across restart | `scheduler:snapshot` / `triggers:snapshot` in memory; past-due tasks catch up on boot | `SableCore` |
| Owner visibility / sovereignty | `listScheduled` / `removeScheduled` / enable-disable + Tasks view | `SableCore` |

**A scheduled task cannot bypass Guardians, cannot self-authorize, and cannot self-modify.**
The scheduler is a trigger; cognition and authority stay where they already are.

## What was genuinely missing → shipped (smallest coherent change)

1. **`weekly` schedule kind** (`day` 0–6 + hour + minute). This was the single biggest
   natural-language gap — "every Sunday", "every Monday morning" had no representation.
2. **Notification policy** per task (`always` | `on-change` | `on-failure` | `silent`).
   Lets monitoring be quiet (§17): the task still runs, but the *owner ping* is governed
   by policy. `on-change` is reserved (treated as `always` until meaningful-change
   detection lands).
3. **Bounded execution history** (last 10 runs: when, ok/failed, note). Answers
   "what happened while I was gone / what failed", and turns failure into evidence.

All three are additive, reuse the existing Scheduler/Orchestrator/Guardians/persistence,
and are covered by tests (`test/scheduler.test.ts`, +weekly, +notify, +history, +legacy
snapshot backfill).

## Intentionally NOT built (per §4, §30 — no abstraction explosion)

- No `TemporalAgent` / `MonitorAgent` / `SchedulerAgent` / second Orchestrator.
- No second permission, memory, notification, or event system; no new database.
- No "OngoingIntent" subsystem — ongoing intentions are future *behaviour* of this same
  representation (interval + trigger + orchestrator), implemented only when justified.
- No unrestricted always-listening audio (§11) — voice stays under existing controls.
- No timer→self-modification path (§25) — Forge remains owner-gated.
- No verification/retry engine yet — failures are recorded (evidence) but not auto-retried.

## Security / privacy / authority (unchanged, reaffirmed)

- "Scheduled" ≠ "authorized." Guardians remain the authority on every fired action.
- Local-first; snapshots persist in Sable's own memory store.
- Silent monitoring reduces model/tool/notification waste (§16 information value).

## Voice-first readiness

Because a fired task re-enters the normal Orchestrator turn (not a frozen replay), the
same path will serve spoken intent later: "Sable, keep an eye on this" → a `schedule_task`
with a `silent`/`on-change` policy; "what are you watching?" → `listScheduled` + history.
No architectural change is required to reach the conversational surface — only NL polish.

## Deferred design note — presence-gated delivery + assistant etiquette

(Owner request, 2026-08-12; build later, after outside-app actions + perception presence.)

When a task completes while the owner is away/asleep ("send that email tomorrow morning"),
Sable should be able to **hold the mention and surface it when he next returns and they
start talking** — not only fire a push into an empty room. This is NOT a new subsystem; it
is a small `pending-mentions` queue at the seam of three things we already have:

- **Delivery**: add a `deliver-on-next-presence` option to the scheduler's `notify` policy
  (parks the outcome instead of / in addition to pinging).
- **Trigger**: the perception presence signal (`user_present` / conversation-start;
  app-activation before always-on) flushes the queue.
- **Etiquette filter**: reuse §16 information-value + §17 proactive-≠-annoying (cognitive
  doctrine) and the perception attention model to decide what's worth saying — routine/
  expected completions log silently; meaningful or explicitly-requested ones get mentioned;
  failures/blocks surface sooner. "Assistant etiquette" = judgment about the interruption,
  not a fixed response per task. See docs/PERCEPTION.md.

## Recommended next architectural step

Meaningful-change detection for `on-change` (so monitoring pings only on a real delta),
built on the existing KnowledgeVault/claim-diff rather than a new store. Then owner-facing
phrasing ("what are you watching / what failed") wired to `listScheduled` + `history`.
