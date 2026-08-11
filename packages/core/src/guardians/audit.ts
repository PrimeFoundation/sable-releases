/**
 * GUARDIANS — tamper-evident security audit log.
 *
 * Every meaningful defensive decision produces an audit event. The log is a hash
 * CHAIN: each entry's hash covers the previous entry's hash, so a silent edit or
 * deletion anywhere in the middle breaks verification from that point on. It cannot
 * prevent a determined attacker with disk access from truncating the tail, but it
 * makes any in-place tampering *detectable* — which is the point ("preserve
 * evidence", "protected against unauthorized modification").
 *
 * The hash function is INJECTED so this module stays pure/framework-free (the host
 * supplies a real SHA-256; tests can supply any deterministic hash). No node:crypto
 * import here → safe to live in @sable/core without breaking the renderer bundle.
 */

export type AuditDecision = "ALLOW" | "DENY" | "RESTRICT" | "ISOLATE" | "REQUIRE_APPROVAL" | "OBSERVE";
export type AuditSeverity = "INFO" | "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface AuditEventInput {
  timestamp: number;
  severity: AuditSeverity;
  /** What happened, e.g. "capability.denied", "state.transition", "integrity.fail". */
  event: string;
  source: string; // principal / component
  target?: string; // resource acted upon
  action?: string; // operation attempted
  decision: AuditDecision;
  response?: string; // what Guardians did in response
  detail?: Record<string, unknown>;
}

export interface AuditEvent extends AuditEventInput {
  seq: number;
  prevHash: string;
  hash: string;
}

export type HashFn = (input: string) => string;

/** Canonical serialization the hash covers — stable key order, excludes `hash`. */
function canonical(e: Omit<AuditEvent, "hash">): string {
  return JSON.stringify([
    e.seq,
    e.prevHash,
    e.timestamp,
    e.severity,
    e.event,
    e.source,
    e.target ?? null,
    e.action ?? null,
    e.decision,
    e.response ?? null,
    e.detail ?? null,
  ]);
}

const GENESIS = "0".repeat(16);

/**
 * Append-only, hash-chained audit log. Enforcement fails safe: appending never
 * throws on a bad consumer, and verification is a pure read.
 */
export class AuditLog {
  private events: AuditEvent[] = [];
  constructor(private readonly hash: HashFn, seed: AuditEvent[] = []) {
    this.events = [...seed];
  }

  /** Append an event, chaining it to the previous hash. Returns the sealed event. */
  append(input: AuditEventInput): AuditEvent {
    const prevHash = this.events.length ? this.events[this.events.length - 1]!.hash : GENESIS;
    const seq = this.events.length;
    const partial: Omit<AuditEvent, "hash"> = { ...input, seq, prevHash };
    const hash = this.hash(canonical(partial));
    const event: AuditEvent = { ...partial, hash };
    this.events.push(event);
    return event;
  }

  /** All events (defensive copy). */
  all(): AuditEvent[] {
    return [...this.events];
  }

  /** Most recent N events. */
  recent(n = 50): AuditEvent[] {
    return this.events.slice(-n);
  }

  /**
   * Verify the chain. Returns the index of the first broken link, or -1 if the
   * whole chain is intact. A broken link means the log was tampered with at or
   * before that index.
   */
  verify(): number {
    let prev = GENESIS;
    for (let i = 0; i < this.events.length; i++) {
      const e = this.events[i]!;
      if (e.seq !== i || e.prevHash !== prev) return i;
      const { hash, ...rest } = e;
      if (this.hash(canonical(rest)) !== hash) return i;
      prev = e.hash;
    }
    return -1;
  }

  /** True iff the chain verifies end to end. */
  intact(): boolean {
    return this.verify() === -1;
  }
}
