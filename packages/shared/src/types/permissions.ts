/**
 * Capability-based permissions. Nothing in Sable gets access it hasn't
 * declared, and dangerous capabilities require explicit approval.
 * Security is designed in before any powerful tool exists.
 */
export enum Permission {
  READ = "READ",
  ANALYZE = "ANALYZE",
  CREATE = "CREATE",
  MODIFY = "MODIFY",
  EXECUTE = "EXECUTE",
  EXTERNAL_ACTION = "EXTERNAL_ACTION",
  // --- Self-engineering (Sable operating on its own software) ---
  // Ability is never authorization: these are the most dangerous capabilities
  // and are owner-gated. SELF_INSPECT is read-only; the rest can change Sable.
  SELF_INSPECT = "SELF_INSPECT", // read own repo/source/structure
  SELF_MODIFY = "SELF_MODIFY", // write own source (in an isolated dev state)
  SELF_EXTEND = "SELF_EXTEND", // add new capabilities to itself
  SELF_IMPROVE = "SELF_IMPROVE", // refactor/optimize itself
  DEPLOY = "DEPLOY", // apply a validated change to the running system
}

/** Ordered from least to most dangerous. Index used for policy thresholds. */
export const PERMISSION_ORDER: Permission[] = [
  Permission.READ,
  Permission.ANALYZE,
  Permission.SELF_INSPECT,
  Permission.CREATE,
  Permission.MODIFY,
  Permission.EXECUTE,
  Permission.EXTERNAL_ACTION,
  Permission.SELF_EXTEND,
  Permission.SELF_IMPROVE,
  Permission.SELF_MODIFY,
  Permission.DEPLOY,
];

export interface PermissionRequest {
  permission: Permission;
  requestedBy: string;
  reason: string;
}

export type PermissionDecision = "granted" | "denied" | "prompt";
