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
  // --- Core memory (Sable writing its own long-term memory) ---
  // Autonomous like the research Vault: a local, non-destructive note write is
  // auto-granted so save_note and the passive reflection loop flow freely — but
  // the capability is DECLARED, so every write is visible to the audit system.
  MEMORY_WRITE = "MEMORY_WRITE", // write a durable note to long-term memory (local)
  // --- Self-engineering (Sable operating on its own software) ---
  // Ability is never authorization: these are the most dangerous capabilities
  // and are owner-gated. SELF_INSPECT is read-only; the rest can change Sable.
  SELF_INSPECT = "SELF_INSPECT", // read own repo/source/structure
  SELF_MODIFY = "SELF_MODIFY", // write own source (in an isolated dev state)
  SELF_EXTEND = "SELF_EXTEND", // add new capabilities to itself
  SELF_IMPROVE = "SELF_IMPROVE", // refactor/optimize itself
  DEPLOY = "DEPLOY", // apply a validated change to the running system
  // --- Research (Aeon, the sister/brother research intelligence) ---
  // Autonomous within bounds: read/write its own Knowledge Vault (local), and
  // reach the web for research — the latter rate-limited and budgeted, never
  // carrying user data outward.
  RESEARCH_READ = "RESEARCH_READ", // read the Knowledge Vault
  RESEARCH_WRITE = "RESEARCH_WRITE", // write findings/sources to the Vault
  RESEARCH_WEB = "RESEARCH_WEB", // external search/fetch for research (budgeted)
}

/** Ordered from least to most dangerous. Index used for policy thresholds. */
export const PERMISSION_ORDER: Permission[] = [
  Permission.READ,
  Permission.ANALYZE,
  Permission.SELF_INSPECT,
  Permission.RESEARCH_READ,
  Permission.RESEARCH_WRITE,
  Permission.MEMORY_WRITE,
  Permission.CREATE,
  Permission.MODIFY,
  Permission.RESEARCH_WEB,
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
