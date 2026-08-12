import { describe, it, expect } from "vitest";
import { KnowledgeReferenceStore, type RefResolver, type ResolvedItem } from "../src/research/KnowledgeReferences.js";

// A mutable in-memory "Aeon": claims by id, each with a bumpable version.
function fakeResolver() {
  const claims = new Map<string, ResolvedItem>();
  const understandings = new Map<string, ResolvedItem>();
  const resolver: RefResolver = {
    resolveClaim: (id) => claims.get(id),
    resolveUnderstanding: (id) => understandings.get(id),
  };
  return { resolver, claims, understandings };
}

describe("KnowledgeReferenceStore — pointers into Aeon, not copies", () => {
  it("remembers what Sable relied on and recalls it live", () => {
    const { resolver, claims } = fakeResolver();
    claims.set("c1", { statement: "Rust has ownership.", confidence: 0.8, version: 1, verifiedAt: 100 });
    const store = new KnowledgeReferenceStore(resolver);
    store.remember("claim", "c1");
    const r = store.recall("claim", "c1")!;
    expect(r.statement).toBe("Rust has ownership.");
    expect(r.stale).toBe(false);
    expect(store.count()).toBe(1);
  });

  it("detects a revision (stale) via the version compare, and surfaces it in staleRefs", () => {
    const { resolver, claims } = fakeResolver();
    claims.set("c1", { statement: "v1 text", confidence: 0.7, version: 1, verifiedAt: 100 });
    const store = new KnowledgeReferenceStore(resolver);
    store.remember("claim", "c1"); // saw version 1
    // Aeon revises the claim.
    claims.set("c1", { statement: "v2 text (revised)", confidence: 0.9, version: 2, verifiedAt: 200 });
    const r = store.recall("claim", "c1")!;
    expect(r.stale).toBe(true); // seenVersion 1 < current 2
    expect(r.statement).toBe("v2 text (revised)"); // reads the LIVE record, not a copy
    expect(store.staleRefs().map((s) => s.id)).toContain("c1");
  });

  it("acknowledge() clears staleness until Aeon revises it AGAIN (fires once per revision)", () => {
    const { resolver, claims } = fakeResolver();
    claims.set("c1", { statement: "v1", confidence: 0.7, version: 1, verifiedAt: 1 });
    const store = new KnowledgeReferenceStore(resolver);
    store.remember("claim", "c1"); // saw v1
    claims.set("c1", { statement: "v2", confidence: 0.8, version: 2, verifiedAt: 2 }); // Aeon revises
    expect(store.recall("claim", "c1")!.stale).toBe(true);
    store.acknowledge("claim", "c1"); // Sable surfaced the revision
    expect(store.recall("claim", "c1")!.stale).toBe(false);
    expect(store.staleRefs()).toHaveLength(0);
    claims.set("c1", { statement: "v3", confidence: 0.9, version: 3, verifiedAt: 3 }); // revised again
    expect(store.recall("claim", "c1")!.stale).toBe(true); // flags anew
  });

  it("drops a dangling reference when Aeon has forgotten the item", () => {
    const { resolver, claims } = fakeResolver();
    claims.set("c1", { statement: "here", confidence: 0.6, version: 1, verifiedAt: 1 });
    const store = new KnowledgeReferenceStore(resolver);
    store.remember("claim", "c1");
    claims.delete("c1"); // Aeon forgot it
    expect(store.recall("claim", "c1")).toBeUndefined();
    expect(store.count()).toBe(0); // reference dropped, not left dangling
  });

  it("never references something Aeon doesn't have", () => {
    const { resolver } = fakeResolver();
    const store = new KnowledgeReferenceStore(resolver);
    store.remember("claim", "nope");
    expect(store.count()).toBe(0);
  });

  it("survives a snapshot/restore round-trip and re-evaluates staleness live", () => {
    const { resolver, understandings } = fakeResolver();
    understandings.set("u1", { statement: "understanding v1", confidence: 0.7, version: 10, verifiedAt: 10 });
    const store = new KnowledgeReferenceStore(resolver);
    store.remember("understanding", "u1");
    const snap = store.snapshot();
    // Aeon re-consolidates (updatedAt bumps → new version).
    understandings.set("u1", { statement: "understanding v2", confidence: 0.8, version: 20, verifiedAt: 20 });
    const restored = new KnowledgeReferenceStore(resolver, snap);
    expect(restored.recall("understanding", "u1")!.stale).toBe(true);
  });
});
