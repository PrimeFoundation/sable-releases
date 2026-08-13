import {
  Permission,
  PERMISSION_ORDER,
  type PermissionDecision,
  type PermissionRequest,
} from "@sable/shared";
import type { EventBus } from "../events/EventBus.js";

/**
 * A broker resolves a `prompt` decision — in a real UI this pops a confirmation.
 * v0.1 ships a conservative default broker that denies escalated permissions
 * until a UI wires in an approval flow. Security before autonomy.
 */
export interface PermissionBroker {
  request(req: PermissionRequest): Promise<boolean>;
}

/** Policy: what happens for each capability before any human is asked. */
export type PermissionPolicy = Record<Permission, PermissionDecision>;

export const DEFAULT_POLICY: PermissionPolicy = {
  [Permission.READ]: "granted",
  [Permission.ANALYZE]: "granted",
  [Permission.CREATE]: "prompt",
  [Permission.MODIFY]: "prompt",
  [Permission.EXECUTE]: "prompt",
  [Permission.EXTERNAL_ACTION]: "prompt",
  // Core memory. Sable's own long-term memory, mirroring the research Vault (D3):
  // a local, non-destructive note write is auto-granted so save_note and the
  // passive reflection loop are never blocked on a per-note prompt. It is
  // DECLARED rather than silent, so every write emits PERMISSION_REQUESTED/DECIDED
  // and a planted-memory attempt is at least auditable.
  [Permission.MEMORY_WRITE]: "granted",
  // Self-engineering. Sable is meant to be MOSTLY AUTONOMOUS, so reading its own
  // source and running whitelisted, non-destructive self-checks (typecheck /
  // tests / build) is auto-granted — those have no side effects and were the
  // source of needless "approve this self-check?" prompts during background
  // monitoring. Anything that CHANGES the system — modifying its own code,
  // extending/improving itself, deploying — stays strongly gated. Ability is
  // never authorization.
  [Permission.SELF_INSPECT]: "granted",
  [Permission.SELF_MODIFY]: "prompt",
  [Permission.SELF_EXTEND]: "prompt",
  [Permission.SELF_IMPROVE]: "prompt",
  [Permission.DEPLOY]: "prompt",
  // Research (Aeon). Autonomous within bounds (D3): Vault access is Aeon's own
  // local store, and web research is granted but rate-limited/budgeted at the
  // tool layer — never gated behind a per-call prompt, so research flows freely
  // while its resource budget (not a human) is the safety.
  [Permission.RESEARCH_READ]: "granted",
  [Permission.RESEARCH_WRITE]: "granted",
  [Permission.RESEARCH_WEB]: "granted",
};

/** Default broker denies anything requiring a prompt — nothing dangerous auto-runs. */
export class DenyByDefaultBroker implements PermissionBroker {
  async request(): Promise<boolean> {
    return false;
  }
}

export class PermissionManager {
  private policy: PermissionPolicy;

  constructor(
    private readonly events: EventBus,
    private broker: PermissionBroker = new DenyByDefaultBroker(),
    policy: PermissionPolicy = DEFAULT_POLICY,
  ) {
    this.policy = policy;
  }

  setBroker(broker: PermissionBroker): void {
    this.broker = broker;
  }

  setPolicy(policy: Partial<PermissionPolicy>): void {
    this.policy = { ...this.policy, ...policy };
  }

  /** Ranking helper — higher means more dangerous. */
  static rank(p: Permission): number {
    return PERMISSION_ORDER.indexOf(p);
  }

  /** Resolve a single capability, asking the broker when the policy says prompt. */
  async check(req: PermissionRequest): Promise<boolean> {
    this.events.emit("PERMISSION_REQUESTED", req);
    const decision = this.policy[req.permission];
    let granted: boolean;
    if (decision === "granted") granted = true;
    else if (decision === "denied") granted = false;
    else granted = await this.broker.request(req);
    this.events.emit("PERMISSION_DECIDED", { ...req, granted });
    return granted;
  }

  /** Resolve every capability a caller needs; all must pass. */
  async checkAll(
    permissions: Permission[],
    requestedBy: string,
    reason: string,
  ): Promise<boolean> {
    for (const permission of permissions) {
      const ok = await this.check({ permission, requestedBy, reason });
      if (!ok) return false;
    }
    return true;
  }
}
