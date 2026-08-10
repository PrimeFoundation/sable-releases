# Sable Architecture

Sable is built on one non-negotiable principle:

> **The UI must not contain Sable's intelligence.**

Everything that makes Sable *think* lives in `@sable/core`, a pure-TypeScript
package with **zero dependencies on Electron, React, or the DOM**. The desktop
app is just one consumer of that core. This is what lets the model, the shell,
the storage, the tools, and the agents each be replaced independently.

## Repository layout

```
sable/
├── packages/
│   ├── shared/        @sable/shared — types, zod schemas, pure utilities
│   └── core/          @sable/core   — the intelligence layer (framework-free)
│       └── src/
│           ├── events/          EventBus — the observable nervous system
│           ├── config/          resolveConfig — centralized configuration
│           ├── logging/         Logger — structured, secret-redacting logs
│           ├── permissions/     PermissionManager — capability gate
│           ├── models/          ModelProvider abstraction + providers/
│           │   └── providers/   Mock, OpenAI, Anthropic, Local
│           ├── memory/          MemorySystem (working/conversation/LTM/prefs)
│           ├── tools/           Tool, ToolRegistry, SystemStatusTool
│           ├── agents/          Agent, AgentRegistry, GeneralAgent
│           ├── context/         ContextManager — builds model requests
│           ├── tasks/           TaskManager — turn/task ledger
│           ├── orchestrator/    Orchestrator — the turn pipeline
│           ├── infrastructure/  storage/ (StorageAdapter seam)
│           └── SableCore.ts     composition root + public API
└── apps/
    └── desktop/       @sable/desktop — Electron + React shell
        ├── electron/  main.ts (process, window), preload.ts (bridge)
        └── src/        React UI + bridge/ (in-process SableCore + storage)
```

### Mapping to the requested structure

The build directive proposed folders like `core/`, `infrastructure/`,
`integrations/`, `shared/`. Those map cleanly onto an npm-workspaces monorepo:

| Directive concept              | Where it lives                                   |
| ------------------------------ | ------------------------------------------------ |
| `core/orchestrator … events`   | `packages/core/src/*`                            |
| `infrastructure/storage,db`    | `packages/core/src/infrastructure/storage`       |
| `infrastructure/logging,config`| `packages/core/src/logging`, `.../config`        |
| `integrations/openai,anthropic`| `packages/core/src/models/providers/*`           |
| `shared/types,schemas,utils`   | `packages/shared/src/*`                          |
| `apps/desktop`                 | `apps/desktop`                                   |

## The turn pipeline

A user message flows through `Orchestrator.runTurn()`:

```
User message
   │  USER_MESSAGE
   ▼
ContextManager.build()            → MEMORY_RETRIEVED
   │  (system prompt + working-memory window)
   ▼
AgentRegistry.select()            → picks GeneralAgent (v0.1)
   │  MODEL_REQUEST · AGENT_STARTED
   ▼
Agent.handle()
   ├── optional Tool call ────────→ ToolRegistry.execute()
   │                                  → PERMISSION_REQUESTED/DECIDED
   │                                  → TOOL_STARTED/COMPLETED
   └── ModelProvider.complete() ──→ (Mock / OpenAI / Anthropic / Local)
   │  MODEL_RESPONSE · AGENT_COMPLETED
   ▼
Assistant message persisted to MemorySystem
   │  TASK_COMPLETED
   ▼
UI updates (subscribed to the EventBus)
```

Every stage emits a typed event on the **EventBus**, which is exactly what the
System panel's activity stream renders. Every stage is wrapped so that a
provider or tool failure becomes a graceful assistant message and an `ERROR`
event — never a crash.

## Key seams (where replacement happens)

### 1. Model provider — `ModelProvider`

Core never names a vendor. It asks `ProviderRegistry.active()` for *a*
`ModelProvider` and calls `.complete()`. `MockProvider` is the default;
`OpenAIProvider` / `AnthropicProvider` / `LocalModelProvider` are real
implementations that stay inert until configured. Adding `sable-native` later
means writing one class and registering it.

### 2. Persistence — `StorageAdapter`

`MemorySystem` talks to a `StorageAdapter` interface, not a database. v0.1 uses
`MemoryStorageAdapter` (tests) and `LocalStorageAdapter` (desktop). A SQLite or
file adapter drops in with no change to memory or orchestration logic.

### 3. Shell ↔ core — `apps/desktop/src/bridge/sable.ts`

Today the renderer instantiates `SableCore` in-process. It only ever calls
`SableCore`'s small public surface — the same surface an IPC proxy would expose.
To move intelligence into the Electron **main** process (recommended once real,
credentialed providers are used), only this one file changes: swap
`new SableCore(...)` for a proxy that forwards to main over IPC. **No component
changes.** `electron/preload.ts` is the transport that grows to carry it.

### 4. Agents — `Agent`

`GeneralAgent` is the only agent in v0.1. Research / Coding / Computer agents are
new classes behind the identical `Agent` contract, registered in
`AgentRegistry`. Sable stays *one intelligence with many capabilities*, not a
bag of chatbots.

## The learning loop (self-evolving memory)

What makes Sable feel like it *knows* you rather than starting cold every turn:

```
turn completes
   │  (assistant reply already returned to the user)
   ▼
MemoryReflector.reflect(userText, assistantText)   ← fire-and-forget, non-blocking
   │  asks the model: "what durable facts about the USER are worth keeping?"
   ▼
MemorySystem.addFact()  → dedup, persist         → MEMORY_STORED event
   ▼
next turn / new conversation
   ▼
ContextManager.build() → buildSystemPrompt({ creator, userName, memories })
   │  injects Sable's persona + learned facts into the system prompt
   ▼
the model walks into every turn already knowing who it's talking to
```

- **Persona** (`context/persona.ts`) — Sable's identity as a deliberate,
  replaceable component. The **creator** (Marcus Tarrell Stokes Jr) is baked in
  here as a permanent identity fact, independent of the noisy learned memory.
- **MemoryReflector** — runs only with a real (non-demo) provider, serialized,
  and swallows failures so a bad extraction never harms a conversation. This is
  the seed of self-improvement; today it learns facts, later it will store
  skills, summaries, and self-critique.
- **Honest limit:** extraction quality tracks the model. A 7B local model
  occasionally records a wrong or duplicate fact — hence the Settings surface to
  view / forget / wipe memory, and a hardened extraction prompt.

## Subsystem reference

- **EventBus** — synchronous in-process pub/sub with typed events and a bounded
  history ring for hydrating a freshly-opened panel.
- **Logger** — structured `{event, data}` entries, secrets redacted via a
  key-name matcher, console sink + in-memory ring.
- **PermissionManager** — policy maps each capability to
  `granted | denied | prompt`; `prompt` defers to a `PermissionBroker`
  (deny-by-default until a UI grants). `READ`/`ANALYZE` auto-granted.
- **MemorySystem** — one class implementing four interfaces (Working,
  Conversation, LongTerm, Preferences) over a `StorageAdapter`.
- **ToolRegistry** — validates input against the tool's zod schema, enforces the
  tool's declared permissions, then executes; emits tool lifecycle events.
- **ContextManager** — assembles the `ModelRequest` (system prompt + working
  memory). The natural home for future retrieval-augmented context.
- **TaskManager** — minimal task ledger; a "turn" is a task today, multi-step
  agent work later.
- **SableCore** — the composition root. Owns every subsystem, exposes the
  UI-facing API (`sendMessage`, conversations, `systemStatus`, `setProvider`, …),
  and derives the `demo | offline | connected` connection state.
