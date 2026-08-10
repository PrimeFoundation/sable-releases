# Sable Evolution Architecture — Self-Engineering (the Forge)

> Sable should eventually be capable of engineering Sable — understanding its own
> software, diagnosing problems, and applying **authorized**, reversible changes.
> This is a foundational design principle, not a bolt-on. This document defines
> the architecture that makes it possible and the phased path to it.

**Core principle: ABILITY ≠ AUTHORIZATION.** Sable may *know how* to perform an
operation without being *allowed* to. Every self-engineering capability passes
through the permission system, and the dangerous ones are owner-gated.

## The Forge

The **Forge** is Sable's first-class self-engineering subsystem. It is not hidden
inside a generic coding agent — it is a distinct capability with its own seam,
tools, agent, and permissions.

```
packages/core/src/forge/
  Forge.ts     ── the ForgeProvider seam (capability interface) + types
  tools.ts     ── self-inspection tools (SELF_INSPECT), Phase 1
packages/core/src/agents/ForgeAgent.ts  ── the software-engineer agent
apps/desktop/electron/forge.ts          ── privileged main-process implementation
```

### Why the implementation lives in the Electron main process

The Forge needs filesystem, git, and process access — precisely what the
sandboxed renderer must **not** have. So the privileged implementation runs in
the **main process** (a natural "development environment" separate from the
production UI runtime) and is exposed to core through a narrow IPC bridge, the
same pattern as web access. Core depends only on the `ForgeProvider` interface;
where there is no source tree (packaged app, headless tests) there is simply no
provider and the self-inspection tools aren't registered.

## Permission model

New capability-permissions (`packages/shared/src/types/permissions.ts`), ordered
by danger and **never auto-granted** (all `prompt` by default):

| Permission | Meaning | Phase |
|---|---|---|
| `SELF_INSPECT` | read own repo / source / structure | **1 (now)** |
| `SELF_EXTEND` | add new capabilities to itself | 6 |
| `SELF_IMPROVE` | refactor / optimize itself | 7 |
| `SELF_MODIFY` | write own source (isolated dev state) | 3 |
| `DEPLOY` | apply a validated change to the running system | 5 |

These sit on top of the existing `READ / ANALYZE / CREATE / MODIFY / EXECUTE /
EXTERNAL_ACTION` model. The permission broker (owner-gated approval UI) is the
enforcement point.

## How self-development maps onto the existing architecture

Most of the substrate already exists — the directive largely composes what Sable
already has:

| Requirement | Existing mechanism |
|---|---|
| Tools with per-capability gating | `ToolRegistry` + `PermissionManager` |
| Specialized agents behind one contract | `BaseAgent` / `AgentRegistry` routing |
| Model-driven tool use (decide → act → observe) | the agent tool loop |
| Observability | `EventBus` (activity, tasks) |
| Task tracking | `TaskManager` |
| Version control / reversibility | git (branch/commit/revert) |
| Ability ≠ authorization | the permission broker |
| Development tooling seam | the main-process IPC bridge (net, forge) |

What was genuinely missing — and is added now — is **codebase intelligence**,
the **self-\* permissions**, and the **software-engineer agent**.

## The self-modification lifecycle (the destination)

Self-modification is never "overwrite the running runtime." The intended,
controlled lifecycle — most of which is *future* — is:

```
REQUEST → UNDERSTAND → INSPECT → DIAGNOSE → PLAN → AUTHORIZATION
       → ISOLATED DEV STATE (git branch / worktree) → MODIFY → TEST → BUILD
       → SELF-REVIEW → VALIDATE → DEPLOY → HEALTH CHECK → ROLLBACK IF NEEDED
```

- **Isolated development state:** a git branch/worktree, never the production
  checkout in place. "Sable must be able to break itself without permanently
  destroying itself."
- **Test-driven self-repair:** reproduce → write a failing regression test →
  fix → test passes → run the suite → build. A fix isn't "done" because it looks
  right.
- **Self-review:** before applying, Sable critiques its own diff (root cause?
  regression? boundary violation? unrelated edits? simpler solution? tests
  sufficient? docs?).
- **Reversibility:** every significant change is a commit with rollback; deploy
  is health-checked and revertible.
- **Self-improvement as proposals:** major improvements begin as a written
  proposal (problem, evidence, solution, benefit, risks, files, tests, rollback,
  authorization: REQUIRED) — capability, then authorization.

## Phased plan

| Phase | Capability | Status |
|---|---|---|
| **1 — Code awareness** | inspect repo, search source, read source, map architecture | **Implemented (read-only, SELF_INSPECT)** |
| **2 — Developer awareness** | inspect git (branch/commits/changes/diff), run own validation (test/typecheck/build/lint) | **Implemented (read-only + whitelisted validation)** |
| **3 — Controlled modification** | tiered policy (Constitution) + validated, reversible lifecycle on an isolated branch, wired end-to-end | **Implemented + activated (master switch, OFF by default)** |
| **4 — Self-repair** | detect (self_check) → locate (parsed refs) → fix (self_modify, validated) → kept only if green | **Implemented (model-driven loop; correctness enforced by the pipeline)** |
| **5 — Controlled deployment** | promote a validated branch into the codebase, health-check, auto-rollback | **Implemented (owner/loop-triggered, gated)** |
| 6 — Self-extension | design/implement/validate new capabilities, then integrate on approval | future (SELF_EXTEND) |
| 7 — Advanced self-improvement | analyze performance, propose + benchmark architectural improvements | future (SELF_IMPROVE) |

## Phase 1 today — Codebase Intelligence

Tools (all `SELF_INSPECT`, owner-approved on use):

- `inspect_project` — structured repo map: languages, packages, module tree,
  test count, build scripts.
- `search_code` — regex/text search across source, returns `file:line` hits.
- `read_source` — read a source file (bounded, confined to the repository).

The **Forge Agent** is routed for questions about Sable's own software
("investigate your memory system", "how are you built"). It gathers evidence
with these tools before answering, cites files, and — crucially — states that it
can read but **not modify** itself yet, and that changes would require
`SELF_MODIFY` and owner authorization.

**Efficient understanding:** `read_source` is line-ranged and `search_code` is
capped so Sable can navigate by evidence (map → search → read the relevant
slice) instead of re-reading the whole repository per task.

## Phase 2 today — Developer Awareness

Sable can now see its own development state and verify its own health — but
still cannot change itself.

- `inspect_history` (`SELF_INSPECT`) — branch, recent commits, and the current
  working-tree changes, read-only via `git`.
- `read_diff` (`SELF_INSPECT`) — the current uncommitted diff (optionally one
  path), bounded.
- `run_check` (`EXECUTE` **and** `SELF_INSPECT`) — runs exactly one whitelisted
  npm script — `test | typecheck | build | lint` — against Sable itself and
  reports pass/fail, exit code, duration, and trimmed output. Non-destructive;
  there is **no arbitrary-command tool**. Running a process on itself is doubly
  gated because it is both execution and self-directed.

This is the observability substrate that Phase 4 (self-repair) will stand on:
before Sable can fix itself it must be able to *reproduce and confirm* a problem
with its own tests. It can do that now; it cannot yet write the fix.

## Phase 3 today — Controlled Modification (the foundation)

The owner's ratified policy: **restrict only what absolutely needs approval;
allow self-modification everywhere else** (Sable is a private AI). Encoded as two
tiers, with the guardrail built *before* the engine.

### The Constitution — what Sable may not rewrite on its own
`forge/constitution.ts` defines the **protected region**: the permission model,
owner identity/keys, privacy (memory + profiles), the privileged/egress boundary,
config/secrets — and, as the keystone, **the constitution and policy files
themselves**. Everything else is the **open tier**.

> Sable can freely change what it *does*. It cannot freely change what it's
> *allowed to do*. Because loosening a boundary is itself a protected change,
> a bug or a prompt-injection cannot quietly dissolve the guardrails — dissolving
> them is exactly what stops for the owner. **Sable can never autonomously expand
> its own autonomy.**

### The policy — `forge/policy.ts`
`SelfModificationPolicy.classify(proposal)` returns:
- **open** → autonomous, no approval — *but always validated and reversible*.
- **protected** → always requires the owner's approval, however safe it looks.

Deleting real source and self-declared risk tags (`network`, `identity`, …) also
escalate to protected. `requiresValidation` is **always true** — autonomous never
means unvalidated. Deploy follows the tier: open-tier validated changes may
deploy autonomously (health-checked, auto-rollback); protected changes deploy
only on approval. (That is the owner's "both door 2 and door 3", per change.)

### The lifecycle — `forge/SelfModifier.ts`
```
classify → [protected? owner approval] → isolate (work branch)
  → apply edits → VALIDATE (typecheck + tests) → commit  OR  auto-rollback
```
Guarantees by construction: protected changes never proceed unapproved; nothing
(open or protected) is kept unless validation passes; all work is on a throwaway
branch so failures are discarded and the working tree restored; every attempt
emits an auditable `SELF_MOD_*` event. It stops at a **validated commit on an
isolated branch** — it does not touch the running system.

### Activation (done) — how self-modification actually runs
The whole pipeline runs in the **main process**, next to the privileged
`MutationProvider`, so raw writes never reach the renderer. The renderer submits
only a proposal (the `self_modify` tool → IPC); main classifies, gates, isolates,
validates, and commits. Two independent controls guard it:

1. **Master switch** (`/admin <key> selfmod on|off|status`) — default **OFF**.
   While off, nothing self-modifies regardless of tier.
2. **Tiered policy** — open-tier autonomous (validated); protected-tier gated by
   an owner-approval prompt that round-trips to the renderer (deny-safe: no answer
   in 2 min → denied). Every attempt emits an auditable `SELF_MOD_*` event.

The Constitution (protected-path list) was **ratified by the owner**. The
`MutationProvider` (real git+fs, repo-confined, isolated-branch-only) is
implemented and verified against the real repo.

To enable: unlock the owner session, then `/admin <key> selfmod on`.

## Phase 4 today — Self-repair

The loop is closed, and the hard guarantee comes for free from Phase 3: because
`self_modify` re-runs validation on an isolated branch and keeps the change only
if tests + typecheck pass, a proposed fix that doesn't actually work is
auto-reverted. "Fix → must be green" is enforced by the machine, not by trust.

- **Detect:** `self_check` runs the validation gauntlet and reports failures.
- **Locate:** each failing issue now carries `referencedFiles` — file:line
  references parsed straight out of the tsc/vitest output (`forge/diagnose.ts`),
  so Sable jumps to the cause instead of re-searching the repo.
- **Fix:** the Forge agent forms a root-cause hypothesis, adds/adjusts a
  reproducing test for genuine bugs, and proposes a minimal `self_modify`.
- **Verify:** the pipeline validates; if it comes back `reverted`, the agent
  reads the new failure and iterates. It never reports a fix that didn't pass.

This is a **model-driven** loop (the agent chains existing tools), which is the
architecture — no bespoke repair engine, and the correctness gate is structural.

## Phase 5 today — Controlled Deployment

`forge/Deployer.ts` promotes a validated branch into the base branch, re-validates
it there, and rolls back exactly on any failure:

```
record base HEAD → merge branch → re-validate on base
  → deployed   (merged AND still green)
  → rolled-back (reset base to the recorded HEAD)   on any failed check
  → failed      (merge conflict aborted; base untouched)
```

Protected changes require owner `DEPLOY` approval; open-tier may deploy
autonomously. It never restarts the process — promoting code and reloading a
running app are separate concerns, so a deploy makes the change part of the
codebase and a restart applies main-process changes. Owner-invoked today via
`/admin <key> deploy <branch>` (and reachable by the self-repair loop), always
behind the master switch. Every deploy emits `DEPLOY_*` audit events shown in the
System → Self-Engineering panel.

The loop is now end-to-end: **detect → diagnose → fix (validated, isolated) →
deploy (health-checked, reversible)** — every dangerous step owner-gated,
auditable, and reversible.

### What remains
- **Self-extension (Phase 6)** and **advanced self-improvement (Phase 7)** —
  designing/adding new capabilities and benchmarked architectural improvements,
  each as an owner-approved proposal.
- Autonomy tuning: whether the self-repair loop may deploy open-tier fixes fully
  hands-free, or always pause for a glance (the master switch + tier policy make
  either safe).

## Boundaries (invariants)

- The renderer stays sandboxed; all privileged self-engineering is in main,
  behind IPC, behind permissions.
- No path escapes the repository (`read_source` guards traversal).
- No write / git-mutating / deploy capability exists until its phase is
  implemented and authorized — the interface deliberately omits them. Phase 2's
  git access is strictly read (log/status/diff); `run_check` runs only a fixed
  whitelist of the repo's own scripts, never an arbitrary command.
- Production runtime and development environment stay separate; self-modification
  happens in isolation and is reversible.
