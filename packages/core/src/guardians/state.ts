/**
 * GUARDIANS — the security state machine.
 *
 * Sable's defensive posture is an explicit, deterministic state — not a vibe. The
 * state gates how permissive Guardians is: NORMAL runs everything; LOCKDOWN clamps
 * autonomy and privileged tools. Transitions are allowed only along defined edges,
 * and ONLY Guardians may drive them — no AI subsystem can set the security state
 * (it can only emit signals Guardians evaluates).
 */

export type SecurityState =
  | "NORMAL"
  | "SUSPICIOUS"
  | "CONTAINMENT"
  | "LOCKDOWN"
  | "RECOVERY"
  | "VERIFIED";

/**
 * Allowed transitions. Escalation deepens toward LOCKDOWN; de-escalation always
 * routes through RECOVERY → VERIFIED before returning to NORMAL — you never snap
 * back to NORMAL just because a suspicious process stopped.
 */
const EDGES: Readonly<Record<SecurityState, readonly SecurityState[]>> = {
  NORMAL: ["SUSPICIOUS", "CONTAINMENT", "LOCKDOWN"],
  SUSPICIOUS: ["NORMAL", "CONTAINMENT", "LOCKDOWN"],
  CONTAINMENT: ["LOCKDOWN", "RECOVERY"],
  LOCKDOWN: ["RECOVERY"],
  RECOVERY: ["VERIFIED", "LOCKDOWN"], // recovery can fail back into lockdown
  VERIFIED: ["NORMAL", "SUSPICIOUS"],
} as const;

/** What each state permits. Enforcement layers read this to clamp behavior. */
export interface StatePolicy {
  autonomousResearch: boolean;
  selfModification: boolean;
  applicationUpdate: boolean;
  privilegedTools: boolean;
  network: boolean;
  /** Vault/Memory writes still allowed (reads always allowed; writes clamp under threat). */
  protectedWrites: boolean;
  /** Sensitive ops require explicit owner approval regardless of capability. */
  requireOwnerApproval: boolean;
}

export const STATE_POLICY: Readonly<Record<SecurityState, StatePolicy>> = {
  NORMAL:      { autonomousResearch: true,  selfModification: true,  applicationUpdate: true,  privilegedTools: true,  network: true,  protectedWrites: true,  requireOwnerApproval: false },
  SUSPICIOUS:  { autonomousResearch: true,  selfModification: false, applicationUpdate: true,  privilegedTools: true,  network: true,  protectedWrites: true,  requireOwnerApproval: false },
  CONTAINMENT: { autonomousResearch: false, selfModification: false, applicationUpdate: false, privilegedTools: false, network: true,  protectedWrites: false, requireOwnerApproval: true },
  // "Stop the bleeding": clamp autonomy + egress, protect data, preserve evidence.
  LOCKDOWN:    { autonomousResearch: false, selfModification: false, applicationUpdate: false, privilegedTools: false, network: false, protectedWrites: false, requireOwnerApproval: true },
  RECOVERY:    { autonomousResearch: false, selfModification: false, applicationUpdate: false, privilegedTools: false, network: false, protectedWrites: false, requireOwnerApproval: true },
  VERIFIED:    { autonomousResearch: true,  selfModification: false, applicationUpdate: true,  privilegedTools: true,  network: true,  protectedWrites: true,  requireOwnerApproval: false },
} as const;

export function canTransition(from: SecurityState, to: SecurityState): boolean {
  if (from === to) return true;
  return (EDGES[from] ?? []).includes(to);
}

export interface StateChange {
  from: SecurityState;
  to: SecurityState;
  reason: string;
}

/**
 * Deterministic state holder. Rejects illegal transitions. Notifies a listener on
 * change (for audit + the Insignia visual state). It does not decide WHEN to
 * transition — that is the Policy Engine's job from correlated signals — it only
 * guarantees transitions are legal and observable.
 */
export class SecurityStateMachine {
  private current: SecurityState;
  constructor(initial: SecurityState = "NORMAL", private readonly onChange?: (c: StateChange) => void) {
    this.current = initial;
  }

  state(): SecurityState {
    return this.current;
  }

  policy(): StatePolicy {
    return STATE_POLICY[this.current];
  }

  /** Attempt a transition. Returns false (no-op) if the edge is illegal. */
  transition(to: SecurityState, reason: string): boolean {
    if (to === this.current) return true;
    if (!canTransition(this.current, to)) return false;
    const change: StateChange = { from: this.current, to, reason };
    this.current = to;
    this.onChange?.(change);
    return true;
  }
}

/**
 * Deterministic threat-level from correlated signals (explicit model, not intuition).
 * Higher signal combinations raise the level; enforcement maps level → target state.
 */
export type ThreatLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface ThreatSignals {
  unknownProcess?: boolean;
  unauthorizedFileAccess?: boolean;
  privilegedIpcDenied?: boolean;
  integrityFailure?: boolean;
  privilegeEscalationAttempt?: boolean;
  activeCodeExecution?: boolean;
}

export function assessThreat(s: ThreatSignals): ThreatLevel {
  // Modified security component / integrity failure is the top signal.
  if (s.integrityFailure && (s.privilegeEscalationAttempt || s.activeCodeExecution)) return "CRITICAL";
  if (s.integrityFailure || s.privilegeEscalationAttempt) return "HIGH";
  const count = [s.unknownProcess, s.unauthorizedFileAccess, s.privilegedIpcDenied].filter(Boolean).length;
  if (count >= 3) return "HIGH";
  if (count === 2) return "MEDIUM";
  if (count === 1) return "LOW";
  return "LOW";
}

/** The security state a given threat level warrants (enforcement uses this as a target). */
export function stateForThreat(level: ThreatLevel): SecurityState {
  switch (level) {
    case "CRITICAL": return "LOCKDOWN";
    case "HIGH": return "CONTAINMENT";
    case "MEDIUM": return "SUSPICIOUS";
    case "LOW": return "NORMAL";
  }
}
