# Sable

**A personal AI platform — not just a chatbot.**

Sable v0.1 is the *foundation*: a real, native Windows desktop application and a
complete, framework-agnostic intelligence architecture (orchestrator, memory,
tools, agents, permissions, event bus, model-provider abstraction). The actual
AI model does not exist yet — so Sable ships with a **mock intelligence layer**
that lives behind the exact same interface a real model will use. When the real
model arrives, it plugs in without rebuilding the application.

> **The model is a component of Sable, not Sable itself.**

---

## Current capabilities (v0.1)

- Launch a polished, native desktop window (Electron) — an AI *command center*,
  not a website in a box.
- Create, switch, search, rename, and delete conversations.
- Send messages and receive **deterministic mock AI responses**.
- Live **System panel**: core state, model/provider, memory, tools, agents,
  uptime, and a real-time **activity stream** of internal events.
- Clear **DEMO / OFFLINE / CONNECTED** state indication.
- Working **tool system** with a real permission gate (`system_status` tool).
- **Settings** to switch model providers (Mock / OpenAI / Anthropic / Local).
- Graceful error handling — a provider failure never crashes Sable.
- Architecture-ready placeholders for memory, tools, agents, and providers,
  all backed by real interfaces and tests.

## Technology stack

| Layer            | Choice                                             |
| ---------------- | -------------------------------------------------- |
| Desktop shell    | **Electron** (native window, WebView2-free)        |
| UI               | **React 18 + TypeScript**, hand-crafted CSS system |
| Build            | **Vite 5** + `vite-plugin-electron`                |
| Intelligence     | **`@sable/core`** — pure TypeScript, zero UI deps  |
| Validation       | **Zod** runtime schemas                            |
| Tests            | **Vitest** (28 tests over the core)                |
| Monorepo         | **npm workspaces**                                 |

> **Why Electron, not Tauri?** The build directive preferred Tauri. Tauri
> requires the Rust toolchain **and** multi-GB MSVC C++ Build Tools, neither of
> which was present in the target environment, plus long native compile times.
> Electron needs only Node.js and delivers the same goal: a real native window.
> Crucially, **Sable's entire intelligence layer has no dependency on the shell**
> — moving to Tauri later changes only `apps/desktop`, never `packages/core`.
> See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Install

Prerequisites: **Node.js ≥ 20** (v24 tested). No Rust, no C++ toolchain required.

```bash
cd sable
npm install
```

## Run

**Development** (hot-reloading Electron window):

```bash
npm run dev
```

**Run the tests** (28 tests over the core intelligence):

```bash
npm test
```

**Production build** (type-check + bundle renderer, main, preload):

```bash
npm run build
```

**Package a distributable** (Windows portable `.exe`):

```bash
npm run package --workspace @sable/desktop
```

## How demo mode works

By default the active provider is `MockProvider`. It returns deterministic,
intent-aware responses with realistic latency and streaming — believable enough
to build and demo the whole product, honest enough that the UI always flags
**DEMO** on every mock message and in the System panel. Nothing about the mock
leaks upward: the orchestrator, agents, memory, and tools treat it identically
to a real model.

## How the real AI connects later

Sable Core depends only on the `ModelProvider` interface:

```
ModelProvider
├── MockProvider          ← default in v0.1
├── OpenAIProvider        ← real, inert until an API key is set
├── AnthropicProvider     ← real, inert until an API key is set
├── LocalModelProvider    ← OpenAI-compatible local endpoints
└── (future) sable-native ← the eventual first-party model
```

Switching is a runtime setting (Settings → Model Provider) or an env var
(`SABLE_PROVIDER=anthropic`). **No application code changes.** The
`OpenAIProvider` and `AnthropicProvider` are already fully implemented — they
simply refuse to run until you give them a key, keeping v0.1 offline-safe.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for subsystems,
[docs/ROADMAP.md](docs/ROADMAP.md) for the v0.1 → v1.0 progression, and
[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for working on Sable.

## Security posture

- **Security before autonomy.** A capability-based permission system
  (`READ / ANALYZE / CREATE / MODIFY / EXECUTE / EXTERNAL_ACTION`) exists from
  day one. Escalated permissions are denied by default until a UI approval flow
  grants them. No future tool inherits unrestricted access.
- **No secrets committed.** API keys live in memory (Settings) or a local,
  git-ignored `.env`. Core never persists or logs them; logs are auto-redacted.

## License

Private / unreleased. © 2026.
