/**
 * THE SELF-MODIFICATION POLICY — the decision layer that stands in front of any
 * future engine that writes Sable's own source. Given a proposed change, it
 * decides whether Sable may apply it autonomously or must stop for the owner.
 *
 * The owner's directive: restrict only what absolutely needs approval; allow
 * self-modification everywhere else (this is a private AI). This engine encodes
 * exactly that as two tiers:
 *
 *   open      → autonomous. No approval. STILL validated (full test suite +
 *               typecheck + build must pass) and reversible (isolated branch,
 *               commit with rollback). "No human" never means "unchecked."
 *   protected → the change touches the Constitution (permissions, identity,
 *               privacy, egress, or these guardrails themselves). ALWAYS requires
 *               the owner's approval, regardless of how safe it looks.
 *
 * Autonomous never means unvalidated: `requiresValidation` is always true.
 * Deploy follows the tier — open-tier validated changes may deploy autonomously
 * with a health check + auto-rollback; protected changes deploy only on the
 * owner's approval. (That is "both door 2 and door 3", decided per change.)
 */
import { protectedMatch, type ProtectedRule } from "./constitution.js";

export type ChangeKind = "modify" | "create" | "delete";

export interface ProposedFile {
  path: string;
  kind: ChangeKind;
}

/** Explicit risk tags a modifier can raise even when no protected path is hit. */
export type RiskTag = "permissions" | "identity" | "privacy" | "network" | "secrets" | "deploy";

export interface ChangeProposal {
  summary: string;
  files: ProposedFile[];
  /** Optional self-declared risk tags; any of these forces owner approval. */
  touches?: RiskTag[];
}

export type Tier = "open" | "protected";

export interface PolicyDecision {
  tier: Tier;
  /** Protected changes require the owner's approval before applying. */
  requiresApproval: boolean;
  /** ALWAYS true — every self-change must pass validation before it applies. */
  requiresValidation: true;
  /** Open-tier changes may deploy autonomously (health-checked); protected may not. */
  autonomousDeployAllowed: boolean;
  reasons: string[];
  protectedHits: { path: string; rule: ProtectedRule }[];
}

/**
 * Deletion of a non-test source file is treated as protected on its own: removing
 * code is high-consequence and easy to get wrong, so it stops for the owner even
 * outside the Constitution. Test files may be deleted autonomously.
 */
function isRiskyDeletion(f: ProposedFile): boolean {
  if (f.kind !== "delete") return false;
  return !/\.(test|spec)\.[jt]sx?$/.test(f.path);
}

export class SelfModificationPolicy {
  /**
   * Classify a proposed change. The result is deny-safe: anything that touches
   * the Constitution, raises a risk tag, or deletes real code lands in the
   * protected tier and requires the owner. Everything else is open.
   */
  classify(proposal: ChangeProposal): PolicyDecision {
    const reasons: string[] = [];
    const protectedHits: { path: string; rule: ProtectedRule }[] = [];

    for (const f of proposal.files) {
      const rule = protectedMatch(f.path);
      if (rule) {
        protectedHits.push({ path: f.path, rule });
        reasons.push(`${f.path} is protected: ${rule.reason}`);
      }
      if (isRiskyDeletion(f)) {
        reasons.push(`${f.path} would be deleted (removing source code requires approval)`);
      }
    }

    for (const tag of proposal.touches ?? []) {
      reasons.push(`change declares it touches "${tag}" (a protected concern)`);
    }

    const riskyDeletion = proposal.files.some(isRiskyDeletion);
    const tagged = (proposal.touches?.length ?? 0) > 0;
    const isProtected = protectedHits.length > 0 || riskyDeletion || tagged;

    if (!isProtected) {
      reasons.push("change is confined to the open tier — autonomous, but still validated");
    }

    const tier: Tier = isProtected ? "protected" : "open";
    return {
      tier,
      requiresApproval: isProtected,
      requiresValidation: true,
      autonomousDeployAllowed: tier === "open",
      reasons,
      protectedHits,
    };
  }
}
