import { now } from "@sable/shared";
import type { BeliefTier } from "./KnowledgeVault.js";

/**
 * Sable's REFERENCES into Aeon's knowledge — pointers, never copies. She remembers the id
 * and the VERSION of each Aeon item she has relied on; on recall she resolves the pointer
 * against Aeon's live record, so she always reads current confidence, provenance, and
 * freshness, and detects a revision with a single integer compare (seenVersion < current).
 *
 * Because Sable and Aeon share a process today, resolving is a free local call — so this is
 * strictly better than copying: no duplication, no drift, "Aeon pushes updates" for free.
 * (When Aeon eventually moves out of process, `RefResolver` is the seam that becomes an IPC
 * call, and only THEN does a value-cache with TTL earn its complexity.)
 */
export interface KnowledgeRef {
  kind: "claim" | "understanding";
  id: string;
  /** The version Sable last saw — compared against the live version to detect revisions. */
  seenVersion: number;
  seenAt: number;
  uses: number;
}

export interface ResolvedItem {
  statement: string;
  confidence: number;
  version: number;
  verifiedAt: number;
  tier?: BeliefTier;
  sources?: { title: string; url?: string; type?: string }[];
}

/** How references resolve to live knowledge — implemented by Aeon (in-process today). */
export interface RefResolver {
  resolveClaim(id: string): ResolvedItem | undefined;
  resolveUnderstanding(id: string): ResolvedItem | undefined;
}

export interface RecalledKnowledge extends ResolvedItem {
  kind: "claim" | "understanding";
  id: string;
  /** True when Aeon has revised this since Sable last saw it (seenVersion < current). */
  stale: boolean;
}

const CAP = 500;

export class KnowledgeReferenceStore {
  private refs = new Map<string, KnowledgeRef>();

  constructor(private readonly resolver: RefResolver, snapshot?: KnowledgeRef[]) {
    for (const r of snapshot ?? []) this.refs.set(key(r.kind, r.id), r);
  }

  private resolveItem(kind: KnowledgeRef["kind"], id: string): ResolvedItem | undefined {
    return kind === "claim" ? this.resolver.resolveClaim(id) : this.resolver.resolveUnderstanding(id);
  }

  /** Record that Sable relied on a piece of Aeon's knowledge (stamps the version she saw). */
  remember(kind: KnowledgeRef["kind"], id: string): void {
    const item = this.resolveItem(kind, id);
    if (!item) return; // don't reference something that isn't there
    const k = key(kind, id);
    const existing = this.refs.get(k);
    this.refs.set(k, { kind, id, seenVersion: item.version, seenAt: now(), uses: (existing?.uses ?? 0) + 1 });
    this.prune();
  }

  /** Recall a referenced item as LIVE knowledge, flagged stale if Aeon has revised it. */
  recall(kind: KnowledgeRef["kind"], id: string): RecalledKnowledge | undefined {
    const item = this.resolveItem(kind, id);
    if (!item) {
      this.refs.delete(key(kind, id)); // dangling (forgotten/pruned by Aeon) → drop it
      return undefined;
    }
    const ref = this.refs.get(key(kind, id));
    return { ...item, kind, id, stale: ref ? ref.seenVersion < item.version : false };
  }

  /** Mark a revision as SEEN — bump the reference's seenVersion to the live version, so a
   *  revision Sable has already noticed/surfaced isn't flagged as stale again. */
  acknowledge(kind: KnowledgeRef["kind"], id: string): void {
    const ref = this.refs.get(key(kind, id));
    const item = this.resolveItem(kind, id);
    if (ref && item) ref.seenVersion = item.version;
  }

  /** References Aeon has REVISED since Sable last saw them — candidates to re-surface. */
  staleRefs(): { kind: KnowledgeRef["kind"]; id: string; statement: string; seenVersion: number; version: number }[] {
    const out: { kind: KnowledgeRef["kind"]; id: string; statement: string; seenVersion: number; version: number }[] = [];
    for (const ref of this.refs.values()) {
      const item = this.resolveItem(ref.kind, ref.id);
      if (item && ref.seenVersion < item.version) {
        out.push({ kind: ref.kind, id: ref.id, statement: item.statement, seenVersion: ref.seenVersion, version: item.version });
      }
    }
    return out;
  }

  count(): number {
    return this.refs.size;
  }
  list(): KnowledgeRef[] {
    return [...this.refs.values()].sort((a, b) => b.seenAt - a.seenAt);
  }
  snapshot(): KnowledgeRef[] {
    return [...this.refs.values()];
  }

  /** Bound the store: drop the least-used, oldest references beyond the cap. */
  private prune(): void {
    if (this.refs.size <= CAP) return;
    const sorted = [...this.refs.entries()].sort((a, b) => a[1].uses - b[1].uses || a[1].seenAt - b[1].seenAt);
    for (const [k] of sorted.slice(0, this.refs.size - CAP)) this.refs.delete(k);
  }
}

function key(kind: string, id: string): string {
  return `${kind}:${id}`;
}
