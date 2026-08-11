/**
 * GUARDIANS — the decision orchestrator.
 *
 * Ties the three deterministic primitives together into the privileged-action
 * pipeline the architecture defines:
 *
 *   identify caller → check capability → check security state → decide → audit
 *
 * `decide()` is the single entry point every security-sensitive operation will run
 * through. It returns a verdict; it never performs the operation itself. Enforcement
 * (the IPC chokepoint wrapper) calls this and obeys the verdict — a DENY does not
 * run, it is refused. This class is deterministic and framework-free; the host wires
 * it to the IPC layer and supplies a real hash for the audit log.
 */

import { Capability, CapabilityBroker, type Principal } from "./capabilities.js";
import { SecurityStateMachine, type SecurityState, type StatePolicy } from "./state.js";
import { AuditLog, type AuditEvent, type HashFn, type AuditDecision, type AuditSeverity } from "./audit.js";

/** Which state-clamped category an operation belongs to (maps to StatePolicy fields). */
export type OpCategory =
  | "selfMod"
  | "update"
  | "research"
  | "privilegedTool"
  | "network"
  | "protectedWrite"
  | "store"
  | "read";

export interface PrivilegedRequest {
  principal: Principal;
  capability: Capability;
  category: OpCategory;
  target?: string;
  action?: string;
  timestamp: number;
}

export interface Verdict {
  decision: Extract<AuditDecision, "ALLOW" | "DENY" | "REQUIRE_APPROVAL">;
  reason: string;
}

/** Capabilities that always require the owner under an approval-required state. */
const SENSITIVE = new Set<Capability>([
  Capability.SELF_MODIFICATION,
  Capability.APPLICATION_UPDATE,
  Capability.SECURITY_CONFIGURATION,
  Capability.FORGE,
]);

/** Does the current state policy forbid this op category outright? */
function stateForbids(policy: StatePolicy, category: OpCategory): boolean {
  switch (category) {
    case "selfMod": return !policy.selfModification;
    case "update": return !policy.applicationUpdate;
    case "research": return !policy.autonomousResearch;
    case "privilegedTool": return !policy.privilegedTools;
    case "network": return !policy.network;
    case "protectedWrite": return !policy.protectedWrites;
    case "store": return !policy.protectedWrites; // durable writes clamp with protectedWrites
    case "read": return false; // reads are always permitted
  }
}

export class Guardians {
  readonly broker: CapabilityBroker;
  readonly states: SecurityStateMachine;
  readonly audit: AuditLog;

  constructor(opts: {
    hash: HashFn;
    broker?: CapabilityBroker;
    initialState?: SecurityState;
    onStateChange?: (from: SecurityState, to: SecurityState, reason: string) => void;
  }) {
    this.broker = opts.broker ?? new CapabilityBroker();
    this.audit = new AuditLog(opts.hash);
    this.states = new SecurityStateMachine(opts.initialState ?? "NORMAL", (c) => {
      this.audit.append({
        timestamp: 0,
        severity: c.to === "LOCKDOWN" ? "CRITICAL" : c.to === "CONTAINMENT" ? "HIGH" : "MEDIUM",
        event: "state.transition",
        source: "guardians",
        action: `${c.from}→${c.to}`,
        decision: "OBSERVE",
        detail: { reason: c.reason },
      });
      opts.onStateChange?.(c.from, c.to, c.reason);
    });
  }

  state(): SecurityState {
    return this.states.state();
  }

  /**
   * The privileged-action decision. Ordered, fail-closed:
   *   1. Security state may forbid the whole category (→ DENY, or REQUIRE_APPROVAL
   *      when the state demands owner approval and the caller isn't the owner).
   *   2. The caller must hold the capability (consumes a temporary grant if that is
   *      what authorizes it) — else DENY.
   *   3. Under an approval-required state, sensitive capabilities need the owner.
   * Every outcome is audited.
   */
  decide(req: PrivilegedRequest): Verdict {
    const policy = this.states.policy();
    let verdict: Verdict;

    if (stateForbids(policy, req.category)) {
      verdict =
        policy.requireOwnerApproval && req.principal !== "owner"
          ? { decision: "REQUIRE_APPROVAL", reason: `security state ${this.state()} requires owner approval for ${req.category}` }
          : { decision: "DENY", reason: `security state ${this.state()} forbids ${req.category}` };
    } else if (!this.broker.check(req.principal, req.capability)) {
      verdict = { decision: "DENY", reason: `${req.principal} lacks capability ${req.capability}` };
    } else if (policy.requireOwnerApproval && req.principal !== "owner" && SENSITIVE.has(req.capability)) {
      verdict = { decision: "REQUIRE_APPROVAL", reason: `security state ${this.state()} requires owner approval for ${req.capability}` };
    } else {
      verdict = { decision: "ALLOW", reason: "granted" };
    }

    const severity: AuditSeverity = verdict.decision === "ALLOW" ? "INFO" : verdict.decision === "REQUIRE_APPROVAL" ? "MEDIUM" : "HIGH";
    this.audit.append({
      timestamp: req.timestamp,
      severity,
      event: "capability.decision",
      source: req.principal,
      target: req.target,
      action: req.action ?? req.capability,
      decision: verdict.decision,
      detail: { reason: verdict.reason, category: req.category, state: this.state() },
    });
    return verdict;
  }

  /** Drive the security state (Guardians-only). Illegal transitions are refused. */
  setState(to: SecurityState, reason: string): boolean {
    return this.states.transition(to, reason);
  }

  recentAudit(n = 50): AuditEvent[] {
    return this.audit.recent(n);
  }

  /** Whether the audit chain is intact (tamper check). */
  auditIntact(): boolean {
    return this.audit.intact();
  }
}
