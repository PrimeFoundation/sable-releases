/**
 * GUARDIANS — capability model (the deterministic heart of Sable's defense).
 *
 * Guardians decides whether a security-sensitive operation may proceed. Those
 * decisions are made by explicit, deterministic rules — never by an AI model. This
 * module is the capability layer: WHO (a principal/subsystem) may do WHAT (a
 * capability). Deny-by-default; least privilege; sensitive capabilities are granted
 * for a single controlled operation and then gone (no permanent accumulation).
 *
 * It is pure and framework-free so it is exhaustively testable and can be wired
 * into the Electron IPC chokepoint without dragging any host dependency into it.
 */

/** Resource-oriented capabilities (complement Sable's existing action-verb Permission enum). */
export enum Capability {
  FILESYSTEM_READ = "FILESYSTEM_READ",
  FILESYSTEM_WRITE = "FILESYSTEM_WRITE",
  VAULT_READ = "VAULT_READ",
  VAULT_WRITE = "VAULT_WRITE",
  MEMORY_READ = "MEMORY_READ",
  MEMORY_WRITE = "MEMORY_WRITE",
  NETWORK_ACCESS = "NETWORK_ACCESS",
  PROCESS_EXECUTION = "PROCESS_EXECUTION",
  CODE_EXECUTION = "CODE_EXECUTION",
  MODEL_EXECUTION = "MODEL_EXECUTION",
  RESEARCH = "RESEARCH",
  FORGE = "FORGE",
  SELF_MODIFICATION = "SELF_MODIFICATION",
  APPLICATION_UPDATE = "APPLICATION_UPDATE",
  SYSTEM_CONFIGURATION = "SYSTEM_CONFIGURATION",
  /** The keystone: authority over the security boundary itself. Owner-only. */
  SECURITY_CONFIGURATION = "SECURITY_CONFIGURATION",
}

/** Who is asking. Each subsystem is a distinct principal; least privilege per principal. */
export type Principal =
  | "owner"
  | "aeon"
  | "memory"
  | "vault"
  | "forge"
  | "updater"
  | "tools"
  | "guardians"
  | "unknown";

/**
 * Baseline standing grants — least privilege. Sensitive capabilities
 * (SELF_MODIFICATION, APPLICATION_UPDATE, SECURITY_CONFIGURATION) are deliberately
 * NOT standing for any AI subsystem; they must be granted temporarily and per-op.
 */
export const BASE_GRANTS: Readonly<Record<Principal, readonly Capability[]>> = {
  owner: [
    // The owner is the ultimate authority; every capability is available to them.
    ...Object.values(Capability),
  ],
  aeon: [Capability.RESEARCH, Capability.NETWORK_ACCESS, Capability.VAULT_WRITE, Capability.VAULT_READ, Capability.MEMORY_READ, Capability.MODEL_EXECUTION],
  memory: [Capability.MEMORY_READ, Capability.MEMORY_WRITE],
  vault: [Capability.VAULT_READ, Capability.VAULT_WRITE],
  forge: [Capability.FILESYSTEM_READ], // SELF_MODIFICATION only ever as a temporary grant
  updater: [Capability.APPLICATION_UPDATE], // never SELF_MODIFICATION
  tools: [], // each tool is granted only what it needs, per call
  guardians: [Capability.SECURITY_CONFIGURATION], // exclusive holder
  unknown: [], // deny-all — the default for unattributed callers
} as const;

interface TempGrant {
  capability: Capability;
  /** Remaining single-use consumptions. A temporary grant is spent, not lingering. */
  uses: number;
}

/**
 * Deny-by-default capability broker. A principal has a capability iff it is in that
 * principal's standing grants OR it holds an unspent temporary grant. Temporary
 * grants are consumed per check (single controlled operation), then gone.
 *
 * NOTE on the current architecture: because `@sable/core` runs in the renderer
 * today, the main process cannot yet cryptographically attribute an IPC call to a
 * specific subsystem — so at the IPC boundary the effective principal is "owner"
 * (authenticated) or "unknown". This broker is written for the full model so that
 * when principals become attributable (capability tokens / core-in-main), no
 * rewrite is needed. Until then it still enforces the owner/unknown split and the
 * SECURITY_CONFIGURATION exclusivity.
 */
export class CapabilityBroker {
  private readonly base: Record<Principal, Set<Capability>>;
  private readonly temp = new Map<Principal, TempGrant[]>();

  constructor(base: Readonly<Record<Principal, readonly Capability[]>> = BASE_GRANTS) {
    this.base = Object.fromEntries(
      (Object.keys(base) as Principal[]).map((p) => [p, new Set(base[p])]),
    ) as Record<Principal, Set<Capability>>;
  }

  /** Standing (non-consuming) check — does the principal hold this capability by baseline? */
  hasStanding(principal: Principal, cap: Capability): boolean {
    return this.base[principal]?.has(cap) ?? false;
  }

  /**
   * Grant a capability for a bounded number of single operations. Returned is the
   * grant; it auto-expires as `uses` are consumed. Used e.g. when the owner
   * approves ONE Forge self-modification.
   */
  grantTemporary(principal: Principal, cap: Capability, uses = 1): void {
    if (uses <= 0) return;
    const list = this.temp.get(principal) ?? [];
    list.push({ capability: cap, uses });
    this.temp.set(principal, list);
  }

  /** Drop every temporary grant for a principal (e.g. on containment/isolation). */
  revokeTemporary(principal: Principal, cap?: Capability): void {
    if (!cap) {
      this.temp.delete(principal);
      return;
    }
    const list = (this.temp.get(principal) ?? []).filter((g) => g.capability !== cap);
    this.temp.set(principal, list);
  }

  /**
   * The authoritative check + consume. Returns true only if the principal has the
   * capability by standing grant or an unspent temporary grant; a temporary grant
   * is CONSUMED (one use) when it is what authorized the call. Deny-by-default.
   */
  check(principal: Principal, cap: Capability): boolean {
    if (this.hasStanding(principal, cap)) return true;
    const list = this.temp.get(principal);
    if (!list) return false;
    const g = list.find((x) => x.capability === cap && x.uses > 0);
    if (!g) return false;
    g.uses -= 1;
    if (g.uses === 0) this.temp.set(principal, list.filter((x) => x !== g));
    return true;
  }
}

/**
 * Bind a durable-store key + operation to the capability required to touch it. This
 * is what closes the biggest current gap: today `store:set/delete` can write ANY
 * key (identity, Vault, Memory) with no check. Guardians will gate those writes on
 * the capability returned here.
 */
export function capabilityForStoreKey(key: string, op: "read" | "write"): Capability {
  const k = key.toLowerCase();
  // Identity / owner cryptographic root — the security boundary itself.
  if (k.startsWith("identity:") || k.startsWith("sable:identity:")) return Capability.SECURITY_CONFIGURATION;
  // Knowledge Vault (Aeon research store).
  if (k.includes("vault") || k.includes("aeon")) return op === "write" ? Capability.VAULT_WRITE : Capability.VAULT_READ;
  // Conversations / messages / long-term memory / profiles / preferences.
  if (/(^|:)(msgs|conv|ltm|profiles|pref)/.test(k)) return op === "write" ? Capability.MEMORY_WRITE : Capability.MEMORY_READ;
  // Schema / app meta.
  if (k.includes("meta:schema") || k.startsWith("app:")) return Capability.SYSTEM_CONFIGURATION;
  // Anything Guardians-owned.
  if (k.includes("guardian") || k.includes("security")) return Capability.SECURITY_CONFIGURATION;
  // Default: treat unknown durable writes as memory-tier (never silently privileged).
  return op === "write" ? Capability.MEMORY_WRITE : Capability.MEMORY_READ;
}
