# Persona-adherence evaluation (#25)

Sable's identity is meant to be **stable across model providers and sizes**. Swapping to a bigger
or cloud model should change *capability, latency, and depth* — not *who she is*. This harness lets
that be **measured** instead of assumed.

## What it measures

One thing, deterministically: **register adherence** — how often a reply lapses into support-desk
phrasing the persona forbids ("How can I assist you today?", "I'd be happy to…", "As an AI…", an
effusive "Certainly!" opener). It is **not** a general quality score; naturalness, warmth, and depth
still need a human read. It catches the specific regression Marcus reported.

The scorer (`scorePersonaAdherence`) is pure and rule-based (no model-as-judge), so runs are
comparable. The banned list (`CORPORATE_REFLEXES`) is the single source of truth, and a test asserts
the injected VOICE directive names representative members — so what the model is *told* can't drift
from what it's *scored* on.

## How the fix works

`#25` was never a missing-persona bug — the persona is sent every turn and already bans these
openers. The gap: a trivial/greeting turn reached the model with **no** behavioral directive, on the
3B model, which under-weights a rule buried in a long constitution.

Fix (in the codebase's own idiom): `CognitiveRouter` now injects a compact **`VOICE_DIRECTIVE`** on
*every* conversational turn — the operational form of the persona's STYLE/CONVERSATION rules. The
constitution (`persona.ts`) is untouched, so the register holds identically on 3B, 7B, or cloud. The
local **baseline is now `qwen2.5:7b`** (`OllamaProvider`); 3B stays as the fast "light" tier for
trivial turns, where the directive still enforces register.

## Running the comparison

```bash
# Ollama running, with both models pulled:
ollama pull qwen2.5:3b
ollama pull qwen2.5:7b
node scripts/eval-persona.mjs
# add the cloud model to the comparison:
SABLE_ANTHROPIC_API_KEY=sk-... node scripts/eval-persona.mjs
```

It prints, per model: pass-rate, average score, average latency/probe, and every probe that tripped
(with the offending fragment and the reply).

## Interpreting it — the decision

- Treat **7B as the local baseline**. If `7B + the VOICE directive` clears your bar for register
  adherence *and* its latency is acceptable, keep 7B as the local default.
- Don't assume bigger is automatically better — read the naturalness of the passing replies, not just
  the pass-rate. A model can pass the rule check and still sound flat.
- Keep the **cloud provider as an escalation path** for tasks that exceed local capability (the
  cognitive router already routes depth by complexity) — not as the fix for register, which the
  architecture now guarantees regardless of model.

The programmatic pieces (`scorePersonaAdherence`, `runPersonaEval`, `PERSONA_PROBES`) are exported
from `@sable/core` if you want to wire this into CI or Sentinel's self-tests later.
