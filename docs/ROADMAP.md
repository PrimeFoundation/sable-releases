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

## v0.2 — Real model provider

- Wire the Settings key entry through to live `OpenAIProvider` /
  `AnthropicProvider` calls; token streaming into the UI via `stream()`.
- **Move `SableCore` into the Electron main process** behind the IPC bridge, so
  API keys and network calls live in the privileged process, not the renderer.
- Provider health checks feeding the real CONNECTED state.

## v0.3 — Persistent memory

- Replace `LocalStorageAdapter` with a file/SQLite `StorageAdapter` in main.
- Flesh out `LongTermMemory`: embeddings + semantic recall woven into
  `ContextManager`. Conversation summarization for long histories.
- User-preferences surface (name, defaults) backed by `PreferenceStore`.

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
