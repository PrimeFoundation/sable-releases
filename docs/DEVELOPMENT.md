# Developing Sable

## Prerequisites

- **Node.js ≥ 20** (developed on v24). That's it — no Rust, no C++ build tools.
- Windows (the shell targets Windows; the core is OS-agnostic).

## First run

```bash
cd sable
npm install          # installs all workspaces
npm test             # 28 core tests should pass
npm run dev          # launches the Electron dev window with hot reload
```

If `npm install` warns that `electron`'s install script was skipped and the app
won't launch, run its binary fetch manually:

```bash
node node_modules/electron/install.js
```

## Workspace scripts (run from repo root)

| Command                                   | Effect                                     |
| ----------------------------------------- | ------------------------------------------ |
| `npm run dev`                             | Electron + Vite dev server (hot reload)    |
| `npm test`                                | Vitest over `@sable/core`                  |
| `npm run build`                           | Type-check + production bundle             |
| `npm run typecheck`                       | Project-wide `tsc -b`, no emit             |
| `npm run package --workspace @sable/desktop` | Windows portable `.exe` (electron-builder) |

## Project structure

- `packages/shared` — types, zod schemas, utilities. No runtime deps beyond zod.
- `packages/core` — the intelligence. **Never import Electron/React/DOM here.**
  If you're tempted to, the thing you want belongs in `apps/desktop`.
- `apps/desktop` — the shell. Talks to core only through
  `src/bridge/sable.ts`.

## How to…

### Add a model provider

1. Implement `ModelProvider` in
   `packages/core/src/models/providers/YourProvider.ts`.
2. Register it in `packages/core/src/models/ProviderRegistry.ts`.
3. Add its id to the `ProviderId` union in
   `packages/shared/src/types/config.ts` and the Settings list.
4. Add a test in `packages/core/test/providers.test.ts`.

No orchestrator, agent, or UI changes are needed.

### Add a tool

1. Implement `Tool` (name, description, zod `schema`, least-privilege
   `permissions`, `execute`).
2. Register it in `SableCore`'s constructor via `this.tools.register(...)`.
3. The registry enforces schema + permissions automatically.

### Add an agent

1. Implement `Agent` in `packages/core/src/agents/`.
2. `this.agents.register(new YourAgent())` in `SableCore`.
3. Teach `AgentRegistry.select()` when to route to it.

### Change what the System panel shows

Telemetry originates in `SableCore.systemStatus()` (`SystemStatus` type in
shared). The UI reads it in `apps/desktop/src/components/SystemPanel.tsx`. The
activity stream is fed by `EventBus` events via `useSable`.

## Testing conventions

- Tests live in `packages/core/test/*.test.ts` and run in Node (no DOM needed —
  a direct consequence of core being framework-free).
- Use `MemoryStorageAdapter` for deterministic, isolated state.
- Prefer testing behavior through `SableCore`'s public API for integration-level
  confidence (see `sablecore.test.ts`).

## Conventions

- TypeScript `strict` everywhere; no `any` in core.
- Every subsystem emits events for observability rather than logging blindly.
- Secrets never touch disk or logs. `redact()` guards the logger; providers keep
  keys in memory only.
- Interfaces before implementations — if the final thing doesn't exist yet,
  define the seam and stub behind it.
