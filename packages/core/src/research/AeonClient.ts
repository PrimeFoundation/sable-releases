import type { Aeon, Understanding, DispatchInput } from "./Aeon.js";
import type { VaultHit } from "./KnowledgeVault.js";
import type { ResolvedItem } from "./KnowledgeReferences.js";

/**
 * The AEON CLIENT — the single seam through which Sable reaches Aeon's knowledge: resolve
 * references, look up what he knows, and dispatch research. Today Sable and Aeon share a
 * process, so this is a thin pass-through (`InProcessAeonClient`). When Aeon eventually
 * moves to a worker / daemon / remote service, ONLY a new implementation of this interface
 * changes — Sable's retrieval, router, reference store, and gap-handoff all speak to it,
 * not to Aeon directly. That out-of-process implementation is also where a value-cache with
 * TTL + push finally earns its complexity (it does not, in-process).
 *
 * Note on sync vs async: the resolve/lookup methods keep their in-process shapes here. A
 * remote client would back the synchronous `resolve*` calls with a local cache kept fresh by
 * push/TTL, so the hot recall path (retrieve, reference resolution) stays non-blocking —
 * exactly the caching layer the architecture defers until the process boundary is real.
 */
export interface AeonClient {
  /** Resolve a claim reference to its live, provenance-bearing form. */
  resolveClaim(id: string): ResolvedItem | undefined;
  /** Resolve an understanding reference to its live form. */
  resolveUnderstanding(id: string): ResolvedItem | undefined;
  /** Consolidated understandings whose topic matches the query (Sable's richest source). */
  matchUnderstandings(query: string): Understanding[];
  /** Query the Vault for claims relevant to a question. */
  queryVault(question: string, topK: number): Promise<VaultHit[]>;
  /** True if a mission with this (normalized) question is already queued. */
  hasQueued(question: string): boolean;
  /** Hand a research mission to Aeon (a gap or a refresh from a conversation). */
  dispatchResearch(input: DispatchInput): void;
}

/** In-process client: Sable and Aeon share memory, so every call is a direct method call. */
export class InProcessAeonClient implements AeonClient {
  constructor(private readonly aeon: Aeon) {}
  resolveClaim(id: string): ResolvedItem | undefined {
    return this.aeon.resolveClaim(id);
  }
  resolveUnderstanding(id: string): ResolvedItem | undefined {
    return this.aeon.resolveUnderstanding(id);
  }
  matchUnderstandings(query: string): Understanding[] {
    return this.aeon.matchUnderstandings(query);
  }
  queryVault(question: string, topK: number): Promise<VaultHit[]> {
    return this.aeon.queryVault(question, topK);
  }
  hasQueued(question: string): boolean {
    return this.aeon.hasQueued(question);
  }
  dispatchResearch(input: DispatchInput): void {
    this.aeon.dispatch(input);
  }
}
