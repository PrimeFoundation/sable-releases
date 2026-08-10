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
}

/** Ordered from least to most dangerous. Index used for policy thresholds. */
export const PERMISSION_ORDER: Permission[] = [
  Permission.READ,
  Permission.ANALYZE,
  Permission.CREATE,
  Permission.MODIFY,
  Permission.EXECUTE,
  Permission.EXTERNAL_ACTION,
];

export interface PermissionRequest {
  permission: Permission;
  requestedBy: string;
  reason: string;
}

export type PermissionDecision = "granted" | "denied" | "prompt";
