# Sable — Guardians Security Architecture Assessment

**Status:** ASSESSMENT / PROPOSAL. No Guardians enforcement code has been written.
This document is the inspect-first deliverable; major implementation waits for the
owner's approval. Scope is **defensive only** — protect, detect, block, contain,
isolate, recover. Never retaliate, exploit, scan, or attack any external system.

---

## 0. What Sable ALREADY has (so we don't rebuild it)

Guardians is **~40% unification of existing controls**, not a green-field build.
Inventory of real, in-tree security mechanisms:

| Concern | Already exists | Where |
|---|---|---|
| Renderer isolation | `contextIsolation: true`, `nodeIntegration: false` | `electron/main.ts` |
| CSP | tight `default-src 'self'` + allowlisted `connect-src` | `index.html` |
| Navigation control | `setWindowOpenHandler` denies; `will-navigate` blocked | `electron/main.ts` |
| OS permission gate | only mic granted; all else denied | `setPermissionRequestHandler` |
| Permission model | `Permission` enum + `DEFAULT_POLICY` + deny-by-default broker | `packages/core/src/permissions` |
| Self-mod governance | master switch (default OFF) + tiered policy | `electron/selfmod.ts` |
| Protected boundary | Constitution — protected paths need owner approval; **can't self-expand autonomy** | `packages/core/src/forge/constitution.ts` |
| FS path guarding | Forge reads are repo-root-jailed (traversal-blocked) | `electron/forge.ts:189,274` |
| Update trust | signed-manifest verification; rejects unsigned/tampered/untrusted (16 tests) | `electron/updateVerify.ts` |
| App/data separation | `dataIsolation()` asserted every launch | `electron/main.ts` |
| Data-schema safety | fail-closed migration runner + downgrade guard | `packages/core/.../migrations.ts` |
| Self-monitoring | Sentinel + AutoRepair | `packages/core/src/forge` |
| Recovery primitive | safe-mode state machine (start-failure counter) | `electron/main.ts` + `SableCore` |
| Backup/restore | identity + full-data backup/restore | `SableCore.exportBackup/importBackup` |
| Audit logging | structured leveled logger to file | `electron/log.ts`, `Logger` |

**What is genuinely missing** (Guardians' real work): a *unified* deny-by-default
**capability broker over IPC**, a **security state machine** with teeth, **runtime
integrity verification**, **process/network monitors**, a **tamper-evident audit
store**, **Guardians self-protection**, and a **simulation harness**.

---

## 1. Current security architecture

```
                 ┌─────────────────────────── Electron main (Node, trusted) ───────────────────────────┐
   USER ── UI ──▶│  IPC handlers  ─▶  store / forge / selfmod / net / tts / pdf / vision / update       │
 (renderer,      │      ▲                                                                                │
  isolated,      │      │ preload.cjs (contextBridge: window.sableNative)                                │
  CSP, no Node)  │      └── narrow, named channels only — no generic execute()/eval                      │
                 └────────────┬───────────────────────────────┬───────────────────────────┬────────────┘
                       @sable/core (in renderer today)   filesystem (repo-jailed)     network (Ollama/HF/APIs)
                       Aeon · Vault · Memory · Forge ·
                       Tools · Permissions · Identity
```

Core runs **in the renderer** today (a documented seam: `bridge/sable.ts`), talking
to the trusted main process only through the preload's named IPC channels.

## 2. Current security posture — findings

**Strong:**
- Renderer is context-isolated, no Node integration, tight CSP with an allowlisted
  `connect-src`. No generic `execute(cmd)` / `readAnyFile(path)` IPC exists.
- Forge filesystem access is **jailed to the repo root** with explicit traversal
  checks (`abs.startsWith(root + sep)`).
- Self-modification is **OFF by default**, tiered, and the Constitution makes the
  security boundary itself a protected path — *Sable cannot autonomously widen its
  own autonomy*. This is exactly the Guardians self-protection principle, already
  partly realized.
- Update verification is implemented and adversarially tested.

**Gaps (Guardians targets), most-significant first:**
1. **`store:get/set/delete/keys` is a generic key-value bridge.** Any renderer code
   — including anything that slipped past CSP — can read or overwrite **any** key,
   including `identity:state`, the Vault, and Memory. This is the single biggest
   internal attack surface. *No per-key capability check exists.*
2. **`sandbox: false`.** The preload runs unsandboxed. Worth revisiting (Piper/pdf
   paths may depend on it) — a hardening item, not a crisis given contextIsolation.
3. **No runtime integrity verification** of the exe, preload, asar, or Guardian
   policy — a tampered on-disk file is trusted.
4. **`sable:fetchUrl` / `webSearch`** can reach arbitrary URLs from the trusted main
   process (SSRF-shaped) — no destination policy beyond CSP (which only binds the
   renderer, not main-process fetches).
5. **No security state machine or active response** — controls are individually
   sound but not coordinated; nothing can declare "containment" and clamp the whole
   system.
6. **Audit is plain logs** — not tamper-evident, not queryable as security events.

## 3. Threat model

**Assets (priority order):** owner identity/credential → Knowledge Vault → Memory →
application + Guardian integrity → update/signing trust → backups → autonomous
capabilities (Forge/self-mod/tools).

**Adversaries:**
- **A1 Malicious content** reaching an AI surface (a poisoned web page Aeon fetches,
  a crafted document) that tries to induce unsafe tool/self-mod/store actions.
- **A2 Local malware** on the user's machine attempting to read the Vault, replace
  the Sable exe, tamper with the update feed cache, or drive privileged IPC.
- **A3 Supply-chain / update** — a spoofed or tampered release.
- **A4 A compromised or misbehaving subsystem** (e.g., Aeon or a tool) exceeding its
  remit.
- **A5 The AI itself** over-reaching (proposing to disable security, self-expand
  privilege, exfiltrate data).

**Out of scope by policy:** offense of any kind. Guardians never attacks A1–A5's
origin.

**Top threats → current mitigation → Guardians adds:**
| Threat | Today | Guardians |
|---|---|---|
| Prompt-injection → self-mod | master switch OFF + Constitution | capability revocation, temporary grants, lockdown |
| Injection → overwrite identity/Vault via `store:set` | *none* | capability broker on store keys |
| Tampered update | verifier rejects (tested) | integrity + audit + owner-approval UI |
| Exe/preload replaced on disk | *none* | integrity manifest + verify-on-launch |
| Subsystem runaway | budgets, Sentinel | isolate/restrict + state machine |
| AI orders "disable Guardians" | Constitution protects paths | deterministic broker refuses at runtime |

## 4. Trust boundaries

1. **User ⇄ Sable** — highest authority. Owner auth via IdentityManager.
2. **Renderer ⇄ Main (IPC)** — the primary technical boundary. Everything crossing
   it is untrusted input to the trusted side. *This is where Guardians enforcement
   must live.*
3. **Sable ⇄ AI/autonomous** — AI *proposes*; deterministic policy *disposes*.
4. **Sable ⇄ filesystem** — repo-jailed (Forge) + app/data separation.
5. **Sable ⇄ network** — Ollama/model APIs/HF only (CSP for renderer; main-process
   fetch needs a policy).
6. **Sable ⇄ update source** — signed-manifest trust boundary.
7. **Guardians ⇄ everything else** — Guardians must be *inside* boundary 2/3 and
   protected from 3 by the Constitution.

## 5. Attack surface map

**Internal (IPC channels) — ranked by privilege:**
- `store:*` — **HIGH** (generic read/write/delete of all durable state) → needs
  capability gating (VAULT/MEMORY/IDENTITY/SECURITY_CONFIG).
- `forge:selfmod:apply|deploy` — **HIGH** (mutates source) → already gated; add
  capability + audit.
- `forge:read|search|listFiles|diff` — MED (repo-jailed read) → keep jail, add audit.
- `forge:runCheck` — MED (runs whitelisted checks) → keep allowlist.
- `sable:fetchUrl|webSearch` — MED (main-process network) → destination policy.
- `vision:captureScreen` — MED (screen capture) → capability + explicit intent.
- `tts:synthesize`, `pdf:extract` — LOW (spawns bundled piper / parses a file).
- `sable:diagnostics|appInfo|updateStatus` — LOW (read-only).
- `win:*`, `markHealthy` — LOW.

**External:** the model runtime (Ollama :11434), model API endpoints, HF downloads,
the (future) update feed, fetched web content, imported files/backups, the installer.

## 6. Update / installer security assessment

**Done:** signed-manifest verification (Ed25519 over canonical body), https-only
feed, version + channel checks, **rejection of unsigned / wrong-key / garbage /
tampered / malformed / wrong-channel** manifests — 16 passing integrity tests.
`downloadAndApply()` refuses; three switches gate everything; `publish:null`.

**Gaps to enabling (owner-authorized, future):** (a) **code-signing certificate**
(installer currently unsigned → SmartScreen warning; also required to sign update
artifacts), (b) a **signed release feed + private key kept offline** (never in repo/
package), (c) **artifact hash/integrity** check post-download, (d) **rollback** to a
known-good version, (e) **owner-approval UI** showing version/signature/integrity/
notes/capabilities. Guardians owns (c)–(e) and the launch-time integrity check.

## 7. Guardians architecture (proposal)

Deterministic core; AI is advisory only.

```
                 ┌──────────────── GUARDIANS (main process, protected) ─────────────────┐
   IPC request ─▶│  1 Policy Engine (deterministic rules + risk model)                   │
                 │  2 Capability Broker (deny-by-default; grants are scoped + temporary)  │
                 │  3 Integrity Verifier (exe/preload/asar/policy hashes)                 │
                 │  4 Monitors (process, network, IPC-rate, config) — OBSERVABILITY       │
                 │  5 Security State Machine (NORMAL…LOCKDOWN…RECOVERY)                    │
                 │  6 Audit Store (append-only, hash-chained)                             │
                 │  7 Responder (block / revoke / restrict / isolate / lockdown / recover)│
                 │  8 (optional, later) AI Security Analyst — RECOMMENDS ONLY             │
                 └───────────────────────────────┬──────────────────────────────────────┘
                                                 │ every privileged IPC routes through here
```

**The privileged-action pipeline** every security-sensitive IPC will follow
(deterministic, non-bypassable — wrapped around the IPC dispatcher itself):

```
request → identify caller → identify target → validate input → check capability
        → assess risk → check security state → ALLOW/DENY/RESTRICT/ISOLATE/APPROVE
        → execute → verify result → audit
```

**Enforcement is architectural, not advisory:** the pipeline is a wrapper installed
at the single `ipcMain.handle` chokepoint. A handler cannot be reached except
through it; there is no second route. This is the "no security theater" guarantee —
a blocked op does not run, it is not merely logged.

**Separation of enforcement vs observability (fail-safe):** the Policy Engine +
Capability Broker + State Machine are **enforcement** — they fail **closed** (if the
policy store is unreadable, deny privileged ops). Monitors + Analyst are
**observability** — they fail **open** (a crashed monitor must never brick Sable;
it degrades detection, not usability).

### 7.1 Process model & hosting (in-process vs standalone)

A recurring question: should Guardians be a **standalone service** so it survives
Sable crashing/being compromised, rather than dying with the app? The answer is
**layered**, not either/or:

- **Enforcement lives in the main process — necessarily.** Guardians gates
  privileged operations *at the IPC chokepoint*, synchronously, inline. A separate
  process cannot sit in the middle of that call without adding latency and its own
  spoofable trust channel — moving the boundary, not securing it. So the Policy
  Engine + Capability Broker + State Machine run in the main process.
- **This already delivers most of the isolation the "standalone" instinct wants.**
  The primary threat — the AI over-reaching or prompt-injection via fetched content
  — originates in the **renderer** process, where `@sable/core` runs. Enforcement is
  in the **main** process: a *separate OS process*. A compromised renderer cannot
  disable or bypass it; it can only send IPC that Guardians judges. Guardians is
  already "outside" the component most likely to be compromised.
- **A full standalone service for enforcement is rejected** — it can't gate IPC from
  outside, it would need admin/SYSTEM to install as a Windows Service (the app is
  currently clean per-user, no-admin), it becomes its *own* attack surface, and it
  adds instability the directive explicitly warns against. It also doesn't help
  against a truly compromised main process (that attacker already holds the user's
  privileges and could attack the service too).
- **Where standalone genuinely helps → a minimal external Watchdog (later phase).**
  A small, dedicated companion process whose ONLY jobs are **liveness detection,
  file-integrity checks of Sable while it's down, evidence preservation, restart,
  and owner alerting** — deliberately tiny so it isn't itself a meaningful attack
  surface. It provides the *survival* guarantee (Guardians outlives a Sable crash)
  without relocating enforcement or taking on service-level privilege/complexity.

**Summary:** enforcement in-process (main), a minimal external watchdog layered on
top for survival/recovery. Not a heavyweight standalone service.

## 8. Permission / capability model (proposal)

Sable already has an **action-verb** permission enum (READ, MODIFY, EXECUTE,
SELF_MODIFY, DEPLOY, …). Guardians adds a **resource-capability** layer and binds
the two. Capabilities:

```
FILESYSTEM_READ  FILESYSTEM_WRITE  VAULT_READ  VAULT_WRITE  MEMORY_READ  MEMORY_WRITE
NETWORK_ACCESS  PROCESS_EXECUTION  CODE_EXECUTION  MODEL_EXECUTION  RESEARCH  FORGE
SELF_MODIFICATION  APPLICATION_UPDATE  SYSTEM_CONFIGURATION  SECURITY_CONFIGURATION
```

**Least privilege — each subsystem gets only what it needs (proposed grants):**
| Subsystem | Capabilities |
|---|---|
| Aeon / research | RESEARCH, NETWORK_ACCESS (destination-limited), VAULT_WRITE, MEMORY_READ |
| Memory | MEMORY_READ/WRITE |
| Vault | VAULT_READ/WRITE (writes audited) |
| Forge | FILESYSTEM_READ; **SELF_MODIFICATION only as a temporary, single-operation grant** |
| Tools | per-tool minimal (e.g. web tool → NETWORK_ACCESS only) |
| Updater | APPLICATION_UPDATE (never SELF_MODIFICATION) |
| Guardians | SECURITY_CONFIGURATION (exclusive — nothing else may hold it) |

**Temporary privilege:** sensitive capabilities (SELF_MODIFICATION, APPLICATION_
UPDATE) are granted for **one controlled operation** and auto-revoked — no permanent
accumulation. Maps onto the existing selfmod master-switch + approval round-trip.

**`store:*` gets bound to capabilities by key-prefix:** `identity:*`→SECURITY_
CONFIGURATION, `*vault*`→VAULT_WRITE, `msgs:/conv:/ltm:`→MEMORY_WRITE, `meta:schema`
→SYSTEM_CONFIGURATION. This closes the #1 gap without breaking the store API.

## 9. Security state machine

```
NORMAL ──anomaly──▶ SUSPICIOUS ──confirmed threat──▶ CONTAINMENT ──escalation──▶ LOCKDOWN
   ▲                                                      │                         │
   │                                                      ▼                         ▼
 VERIFIED ◀──integrity+health OK── RECOVERY ◀────────── (contained) ◀───────────────┘
```

- **NORMAL** — full function; observe + baseline.
- **SUSPICIOUS** — heightened logging; still allow; correlate events.
- **CONTAINMENT** — revoke risky capabilities, pause autonomous research, restrict
  the implicated subsystem; Vault/Memory to protected mode.
- **LOCKDOWN** — "stop the bleeding": pause Aeon/Forge, disable code-exec/self-mod/
  updates, restrict network + tools, protect Vault/Memory/config, require owner
  approval for anything sensitive. **Non-destructive; preserves evidence.**
- **RECOVERY** — verify integrity + config + data; restore known-good if needed;
  restart services; re-run health checks. Does *not* auto-return to NORMAL.
- **VERIFIED → NORMAL** — only after integrity + health pass.

**Transitions are deterministic and Guardians-only.** No AI/subsystem can set the
state; they can only emit signals the Policy Engine evaluates. Risk uses explicit
correlation (unknown-file = LOW; +unauthorized-process = MED; +privileged-IPC
attempts = HIGH; modified-security-component +privilege-escalation +active-exec =
CRITICAL).

## 10. Recovery strategy

Reuses the existing backup/restore + safe-mode primitives, gated by verification:
1. Preserve evidence (freeze audit segment).
2. Verify **application integrity** (hash manifest) and **security config**.
3. Verify **data integrity** before trusting Vault/Memory/backups — never blindly
   restore possibly-poisoned data.
4. Restore known-good **app version** (rollback) and/or **verified backup**.
5. Restart affected services; re-run health checks.
6. **Remain restricted** if integrity can't be verified; notify the owner.

## 11. Testing strategy

Deterministic security is testable security. Planned suites (Vitest):
- **Capability enforcement** — each subsystem can/can't do exactly its grants.
- **IPC authorization** — every privileged channel denies without capability.
- **Path traversal** — store-key + filesystem boundary escapes rejected.
- **Update integrity** — *(done: 16 tests)*.
- **Integrity verifier** — tampered exe/preload/asar/policy → detected.
- **State machine** — transitions only under correct conditions; no external set.
- **Guardians self-protection** — self-mod/Forge/Aeon cannot modify Guardian policy.
- **Vault/Memory protection** — suspicious write denied in CONTAINMENT.
- **Lockdown/recovery/rollback** — enter, contain, recover, re-verify.
- **Simulated incursion** — a harmless in-process "attacker" attempts protected
  resource access / protected-file write / unauthorized privileged op / rogue IPC;
  asserts DETECT→BLOCK→CONTAIN→PROTECT→LOG→state-transition→RECOVER. Entirely local;
  no external system touched.

Gate: full suite + typecheck + build + installer smoke + security + update-integrity
must pass. "Builds" ≠ "secure."

## 12. Guardians protects Guardians

- Add Guardian source + policy paths to the **Constitution's protected region**
  immediately (one-line change) so Forge/self-mod already refuse to touch them.
- Guardian **policy + enforcement logic** are integrity-verified; runtime changes to
  them are refused — legitimate changes only via the controlled Forge→test→verify→
  owner-approval→deploy path.
- If Guardians detects its **own** integrity is compromised: assume the boundary is
  untrusted → stop autonomous activity, disable self-mod + unverified updates,
  restrict privileged tools, protect Vault/Memory, alert owner, enter RECOVERY.
- **No AI component can order Guardians to disable itself** — there is no IPC/tool
  that sets `SECURITY_CONFIGURATION`; only the owner can, and destructive changes
  require the deploy pipeline.

---

## Phased implementation plan (maps to the directive's stages)

| Stage | Deliverable | Status |
|---|---|---|
| **1** Architecture + threat model | *this document* | ✅ (pending approval) |
| **2** Electron/IPC hardening | central IPC chokepoint wrapper; revisit `sandbox`; main-process fetch destination policy | proposed |
| **3** Capability system | capability enum + broker + subsystem grant map; bind `store:*` by prefix | proposed |
| **4** FS/process boundaries | keep repo-jail; add process/network monitors (observability, fail-open) | proposed |
| **5** Application integrity | hash manifest of exe/preload/asar/policy; verify on launch | proposed |
| **6** Update verification + installer | verifier ✅; add integrity + rollback + owner-approval UI (still disabled) | partial |
| **7** Vault/Memory protection | capability-gated writes; protected/read-only modes | proposed |
| **8** Forge/self-dev protection | Constitution already gates; add temporary-grant + audit | partial |
| **9** Active defense | Responder: block/revoke/restrict/isolate | proposed |
| **10** Lockdown + recovery | state machine + recovery integration | proposed |
| **11** Simulation environment | in-process incursion harness + tests | proposed |
| **12** Dashboard + diagnostics | Settings → Guardians status (+ Insignia visual state) | proposed |
| **13** External Watchdog | minimal companion process: liveness + file-integrity while Sable is down + evidence + restart + alert (see §7.1) | proposed (later) |
| **14** Anomaly detection / AI analyst | advisory only | future |

**Recommended first increment (smallest high-value slice):** Stage 1 (this) →
Stage 3 capability broker with the **`store:*` binding** (closes the #1 gap) →
Stage 6 launch-time **integrity check** → the **simulated-incursion test**. That
delivers a real, tested enforcement boundary + self-protection without destabilizing
anything, and everything after composes onto it.

**Stability commitment:** enforcement fails closed, observability fails open, and no
Guardian component crash disables all security. Guardians must make Sable harder to
compromise while remaining inspectable, auditable, and under the owner's ultimate
control.

---

*Awaiting the owner's approval before Stage 2+ implementation begins.*
