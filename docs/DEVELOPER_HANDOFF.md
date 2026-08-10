# Sable Developer Handoff

This explains how **any** developer — using **any** coding assistant (Claude
Code, Codex, another agent) or none — can take over Sable and continue
development. Nothing here requires the original developer, their accounts, or the
AI used to build Sable.

> Writing Sable's code does **not** make you its Owner. Ownership is established
> on each installation via the first-run ceremony (see [OWNERSHIP.md](OWNERSHIP.md)).
> This document is about *development*, not *ownership*.

## 1. Clone the repository

```bash
git clone <your-repository-url> sable
cd sable
```

The repo has no dependency on any specific GitHub account. Transfer or fork it
freely; nothing in the code assumes a particular owner or remote.

## 2. Install dependencies

Prerequisites: **Node.js ≥ 20** (v24 tested). No Rust or C++ toolchain.

```bash
npm install
```

Optional, for the local AI brain: install [Ollama](https://ollama.com) and pull
a model. Without it, Sable falls back to the offline mock provider.

```bash
ollama pull qwen2.5:7b
```

## 3. Configure environment

Copy the example and fill in only what you need (all optional for local/mock):

```bash
cp .env.example .env
```

Never commit `.env`. It is git-ignored. Cloud API keys can also be entered at
runtime in **System** instead of `.env`.

## 4. Initialize local development

Everything runs locally. There is no license server, telemetry, or account gate.
On first launch Sable runs its ownership ceremony — that establishes the *app
owner* on that machine and is separate from your role as a *developer*.

## 5. Run tests

```bash
npm test          # 57 tests over @sable/core
```

## 6. Run Sable

```bash
npm run dev       # Electron dev window with hot reload
```

## 7. Understand the architecture

Read [ARCHITECTURE.md](ARCHITECTURE.md). In short: all intelligence lives in
`packages/core` (framework-agnostic TypeScript); `apps/desktop` is one shell over
it; `packages/shared` holds types/schemas. The model, storage, tools, agents, UI,
and shell are each replaceable behind interfaces.

## 8. Add a model provider

1. Implement `ModelProvider` in `packages/core/src/models/providers/`.
2. Register it in `ProviderRegistry`.
3. Add its id to `ProviderId` (`packages/shared`) and the System provider list.
4. Add a test in `packages/core/test/providers.test.ts`.

No orchestrator, agent, or UI changes are required. **Sable does not depend on
Claude/Anthropic** — those are optional, inert-without-a-key integrations.

## 9. Build a production release

```bash
npm run build                              # type-check + bundle
npm run package --workspace @sable/desktop # Windows portable .exe (electron-builder)
```

## Switching coding assistants

Sable contains **no Claude-specific runtime dependency**. Claude Code was only a
development tool. You can continue with Codex, another agent, an IDE, or by hand —
the project builds and runs identically. If you use a different assistant, point
it at this file and `ARCHITECTURE.md`.

## Portability checklist

- [ ] `git clone` on a fresh machine
- [ ] `npm install && npm test && npm run dev`
- [ ] No secrets required to build/run (mock/local work offline)
- [ ] Ownership ceremony establishes a new owner independent of any prior account
- [ ] No step depends on the original developer's or the AI's accounts
