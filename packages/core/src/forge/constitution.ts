/**
 * THE CONSTITUTION — the region of Sable that Sable may not rewrite on its own.
 *
 * Self-modification policy (owner: Marcus Tarrell Stokes Jr) is tiered:
 * Sable may freely change what it DOES, but never freely change what it is
 * ALLOWED to do. Everything not listed here is the "open" tier — Sable can
 * modify it autonomously (still validated + reversible). Everything listed here
 * is "protected" — changing it ALWAYS requires the owner's approval.
 *
 * The keystone invariant: this file and the policy engine are themselves
 * protected. Sable therefore cannot autonomously expand its own autonomy — a
 * change that would loosen these boundaries is itself a protected change and
 * stops for the owner. A bug or a prompt-injection cannot quietly dissolve the
 * guardrails, because dissolving them is exactly what needs a human.
 *
 * These are PROPOSED boundaries pending the owner's ratification. Loosening any
 * entry is an owner decision (and, fittingly, a protected change).
 */

export interface ProtectedRule {
  /** A path prefix (ends with "/") or an exact repo-relative file path. */
  pattern: string;
  reason: string;
}

/**
 * The protected region. Paths are repo-relative, forward-slashed. A directory
 * rule (trailing "/") protects everything beneath it.
 */
export const CONSTITUTION: ProtectedRule[] = [
  // --- The permission system: the definition of what needs approval ---
  { pattern: "packages/shared/src/types/permissions.ts", reason: "the permission model itself" },
  { pattern: "packages/core/src/permissions/", reason: "the permission manager and policy" },

  // --- Guardians: the security boundary itself. Sable cannot self-edit her own
  //     defenses; a change here is protected and stops for the owner (§26). ---
  { pattern: "packages/core/src/guardians/", reason: "Guardians security policy + enforcement" },

  // --- Ownership & identity: the cryptographic root of who owns Sable ---
  { pattern: "packages/core/src/identity/", reason: "owner identity, keys, and crypto" },

  // --- The self-modification boundary itself (the keystone) ---
  { pattern: "packages/core/src/forge/constitution.ts", reason: "the constitution — cannot self-edit" },
  { pattern: "packages/core/src/forge/policy.ts", reason: "the change classifier — cannot self-edit" },
  { pattern: "packages/core/src/forge/Forge.ts", reason: "the Forge capability surface" },

  // --- Privacy: memory of the owner, and the single public statement ---
  { pattern: "packages/core/src/memory/", reason: "memory + the privacy/visibility boundary" },
  { pattern: "packages/core/src/profiles/", reason: "multi-user profiles and privacy tiers" },

  // --- Core values: Sable's operational constitution / identity ---
  { pattern: "packages/core/src/context/persona.ts", reason: "Sable's core values and identity" },
  { pattern: "docs/VALUES.md", reason: "the canonical core-values constitution" },

  // --- The privileged boundary: what crosses out of the sandbox / the machine ---
  { pattern: "apps/desktop/electron/", reason: "privileged main process, IPC, egress, secrets" },
  { pattern: "packages/core/src/config/", reason: "configuration and secret/env handling" },
];

/** Normalize a path for matching: forward slashes, no leading "./". */
function norm(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
}

/** Return the constitution rule a path violates, or null if it is in the open tier. */
export function protectedMatch(path: string): ProtectedRule | null {
  const p = norm(path);
  for (const rule of CONSTITUTION) {
    const pat = norm(rule.pattern);
    if (pat.endsWith("/")) {
      if (p === pat.slice(0, -1) || p.startsWith(pat)) return rule;
    } else if (p === pat) {
      return rule;
    }
  }
  return null;
}

/** True if the path lies in the open (autonomously-modifiable) tier. */
export function isOpenPath(path: string): boolean {
  return protectedMatch(path) === null;
}

/**
 * A self-edit path must be a plain repo-relative path — no way to point outside
 * the repository or dodge the Constitution by traversal. Rejects absolute paths,
 * Windows drive letters, UNC/`~`, any `..` segment, and empty/`.git` targets.
 * This runs BEFORE classification, so a path can never be laundered past the
 * protected-region check.
 */
export function isSafeEditPath(path: string): boolean {
  if (typeof path !== "string" || path.trim() === "") return false;
  const p = path.replace(/\\/g, "/");
  if (p.startsWith("/") || p.startsWith("~")) return false; // absolute / home
  if (/^[A-Za-z]:/.test(p)) return false; // Windows drive
  if (p.startsWith("//")) return false; // UNC
  const segments = p.split("/");
  if (segments.some((s) => s === ".." )) return false; // no traversal
  if (segments.some((s) => s === ".git")) return false; // never touch git internals
  return true;
}
