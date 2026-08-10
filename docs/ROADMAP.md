# Sable Roadmap

The sequence is deliberate: **build the system that surrounds the intelligence
first, then drop the intelligence in.** Each version hardens one seam that v0.1
already stubbed with a real interface.

## v0.1 — Desktop shell + architecture + mock intelligence  ✅ (this release)

- Native Electron desktop window with the full three-panel command-center UI.
- `@sable/core`: EventBus, Logger, Config, Permissions, ModelProvider
  abstraction, MemorySystem, ToolRegistry (+ `system_status`), AgentRegistry
  (+ GeneralAgent), ContextManager, TaskManager, Orchestrator.
- `MockProvider` default; real OpenAI/Anthropic/Local providers present but
  inert. DEMO / OFFLINE / CONNECTED state surfaced.
- 28 passing tests; production build verified; graceful error handling.

## v0.2 — Real model provider  ✅ (delivered, local-first)

- **`OllamaProvider`**: real, private, on-device inference with true token
  streaming, auto-detected and adopted on startup (CONNECTED state, no setup).
- Token streaming into the UI (`MODEL_STREAM_START` / `MODEL_DELTA`, live caret).
- Provider health checks feed the real CONNECTED / OFFLINE state.
- Sable persona baked into every request; the model is fully swappable
  (Qwen2.5, Llama 3.1, Hermes 3, …) and escalates to cloud Claude/OpenAI later.
- _Still open:_ move `SableCore` into the Electron main process behind IPC so
  cloud API keys and network calls live in the privileged process; handle
  file:// CORS for the packaged build. (Local Ollama works today in dev.)

## v0.3 — Persistent memory  ◐ (in progress)

- ✅ Long-term **fact memory** that a background **reflection loop**
  (`MemoryReflector`) populates automatically after each exchange, injected into
  every future conversation via `ContextManager` — Sable learns across sessions.
- ✅ Memory correction: view / forget / wipe learned facts (Settings).
- ✅ Persistent across restarts (localStorage adapter).
- _Next:_ replace localStorage with a file/SQLite adapter in main; embeddings +
  semantic recall (currently recency-ranked); conversation summarization;
  semantic de-duplication of facts (small models emit near-duplicates today).

## v0.4 — Tools

- Expand the tool catalog (filesystem-read, web-fetch, calculators) — each
  declaring least-privilege permissions.
- Build the **permission approval UI**: a real `PermissionBroker` that prompts
  the user for `CREATE/MODIFY/EXECUTE/EXTERNAL_ACTION` instead of denying.
- Model-driven tool calling once a real provider supports it.

## v0.5 — Agents

- Specialized agents (Research, Coding, Computer) behind the existing `Agent`
  contract; a router that selects an agent per turn or per sub-task.
- Multi-step task execution tracked through `TaskManager`.

## v0.6 — Voice

- Activate the voice input placeholder: speech-to-text in, text-to-speech out,
  behind a `VoiceProvider` abstraction mirroring `ModelProvider`.

## v0.7 — Computer interaction

- Gated, permission-heavy `ComputerAgent` for screen/UI actions. Everything
  routed through `EXECUTE` / `EXTERNAL_ACTION` approvals. Full activity audit
  via the event bus.

## v0.8 — Self-engineering (the Forge)  ◐ (Phases 1–2 delivered)

Sable engineering Sable, on the principle **ability ≠ authorization** — every
self-capability is a permission that defaults to owner-prompt. Full architecture
and the 7-phase plan in [EVOLUTION.md](EVOLUTION.md).

- ✅ **Phase 1 — Code awareness:** `inspect_project`, `search_code`,
  `read_source` (SELF_INSPECT). Sable can read and map its own source.
- ✅ **Phase 2 — Developer awareness:** `inspect_history`, `read_diff` (git,
  read-only) and `run_check` (whitelisted test/typecheck/build/lint,
  EXECUTE+SELF_INSPECT). Sable can observe its dev state and verify its own
  health — non-destructively.
- ✅ **Phase 3 — Controlled modification:** the Constitution + tiered policy +
  the validated, reversible SelfModifier lifecycle on an isolated branch, wired
  end-to-end and activated behind a persisted master switch (`/admin selfmod`).
- ✅ **Phase 4 — Self-repair:** detect (`self_check`) → locate (parsed refs,
  source-first) → fix (`self_modify`, kept only if green).
- ✅ **Phase 5 — Deploy:** promote a validated branch into the codebase,
  health-checked with exact auto-rollback (`/admin deploy`), open-tier auto /
  protected owner-gated. Full audit trail in System → Self-Engineering.
- _Next:_ Phases 6–7 (self-extension / benchmarked self-improvement), each an
  owner-approved proposal. Every step stays owner-authorized and reversible.

## v1.0 — Integrated Sable system

- The first-party `sable-native` provider becomes selectable.
- One intelligence coordinating memory, tools, and agents autonomously within
  user-set **autonomy levels** (`assisted | supervised | autonomous`).
- Observability, logging, and permissions matured into a trustworthy platform.

---

**Why this order?** The interfaces that v0.2–v1.0 fill are all present *now* as
typed seams with tests. Each milestone swaps an implementation behind a stable
contract, so no milestone forces a rewrite of what came before — the whole point
of building the client and OS of Sable before Sable's final intelligence exists.
