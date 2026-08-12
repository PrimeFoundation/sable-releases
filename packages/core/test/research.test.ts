import { describe, it, expect } from "vitest";
import type { EmbeddingProvider } from "../src/embeddings/EmbeddingProvider.js";
import { KnowledgeVault, epistemicFor, isStale, FRESHNESS_HORIZON_MS } from "../src/research/KnowledgeVault.js";
import { Aeon } from "../src/research/Aeon.js";
import { parseSynthesis, classifySource, type ResearchNet, type ResearchModel } from "../src/research/ResearchRunner.js";
import { defaultBudget } from "../src/research/Mission.js";
import { ResearchScheduler } from "../src/research/ResearchScheduler.js";
import { EventBus } from "../src/events/EventBus.js";

const vocab = ["wasm", "memory", "linear", "cat", "agent", "vector"];
function bagEmbedder(): EmbeddingProvider {
  return {
    id: "bag",
    async embed(texts) {
      return texts.map((t) => {
        const w = new Set(t.toLowerCase().split(/\W+/).filter(Boolean));
        return vocab.map((v) => (w.has(v) ? 1 : 0));
      });
    },
  };
}

// A net that returns canned search results + page text.
function fakeNet(): ResearchNet {
  return {
    async webSearch(q) {
      return [
        { title: `WASM memory — ${q}`, url: "https://developer.mozilla.org/wasm-memory" },
        { title: "Random blog", url: "https://medium.com/someone/post" },
      ];
    },
    async fetchUrl(url) {
      return { ok: true, title: url, text: "WebAssembly uses a linear memory model. Memory is a contiguous, mutable array of bytes." };
    },
  };
}

const citingModel: ResearchModel = {
  async synthesize() {
    return [
      "CONCLUSION: WebAssembly uses a single linear memory.",
      "FINDINGS:",
      "- WASM memory is a contiguous linear array of bytes [1]",
      "- It can grow in units of 64KiB pages [1][2]",
      "UNCERTAINTY: multi-memory proposals may change this.",
    ].join("\n");
  },
};

describe("KnowledgeVault", () => {
  it("stores claims with provenance and derives confidence from source quality", async () => {
    const v = new KnowledgeVault(bagEmbedder());
    const s = v.addSource({ title: "MDN", url: "https://developer.mozilla.org/x", type: "official_docs" });
    const claim = await v.addClaim({ statement: "wasm uses linear memory", sourceIds: [s.id] });
    expect(claim.sourceIds).toEqual([s.id]);
    expect(claim.confidence).toBeGreaterThan(0.8); // official_docs = 0.85
    expect(claim.epistemic).toBe("known");
    const hits = await v.query("wasm memory", 1);
    expect(hits[0]?.claim.id).toBe(claim.id);
    expect(hits[0]?.sources[0]?.title).toBe("MDN");
  });

  it("never lets autonomous research assert trusted/integrated belief", async () => {
    const v = new KnowledgeVault(bagEmbedder());
    const s = v.addSource({ title: "x", type: "primary" });
    const claim = await v.addClaim({ statement: "cat", sourceIds: [s.id], tier: "trusted" });
    expect(claim.tier).toBe("validated"); // clamped down
  });

  it("maps confidence to epistemic labels", () => {
    expect(epistemicFor(0.9)).toBe("known");
    expect(epistemicFor(0.65)).toBe("likely");
    expect(epistemicFor(0.45)).toBe("possible");
    expect(epistemicFor(0.9, true)).toBe("disputed");
    expect(epistemicFor(0)).toBe("unknown");
  });

  it("survives snapshot/restore", async () => {
    const v = new KnowledgeVault(bagEmbedder());
    const s = v.addSource({ title: "x", type: "primary" });
    await v.addClaim({ statement: "vector memory", sourceIds: [s.id] });
    const restored = new KnowledgeVault(bagEmbedder(), v.snapshot());
    expect(restored.counts()).toEqual({ sources: 1, claims: 1, contradictions: 0, links: 0 });
    const hits = await restored.query("vector", 1);
    expect(hits.length).toBe(1);
  });
});

describe("KnowledgeVault Phase 4 — contradictions, calibration, freshness", () => {
  // An embedder where identical/near-identical statements embed identically, so
  // a claim and its negation are near-duplicates the reconciler will compare.
  function idEmbedder(): EmbeddingProvider {
    const key = (t: string) => t.toLowerCase().replace(/\bnot \b/g, "").replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();
    const vocab = ["the wasm memory is linear", "electric vehicles reduce emissions"];
    return {
      id: "id",
      async embed(texts) {
        return texts.map((t) => {
          const k = key(t);
          return vocab.map((v) => (k.includes(v) || v.includes(k) ? 1 : 0.001));
        });
      },
    };
  }

  it("records a contradiction and marks both claims disputed on opposite polarity", async () => {
    const v = new KnowledgeVault(idEmbedder());
    const s = v.addSource({ title: "a", type: "journalism" });
    const a = await v.addClaim({ statement: "The wasm memory is linear", sourceIds: [s.id] });
    const b = await v.addClaim({ statement: "The wasm memory is not linear", sourceIds: [s.id] });
    expect(v.getContradictions().length).toBe(1);
    expect(v.getClaim(a.id)!.epistemic).toBe("disputed");
    expect(v.getClaim(b.id)!.epistemic).toBe("disputed");
    expect(v.counts().contradictions).toBe(1);
  });

  it("corroborates same-polarity near-duplicates: merges sources and raises confidence", async () => {
    const v = new KnowledgeVault(idEmbedder());
    const s1 = v.addSource({ title: "a", type: "journalism" }); // 0.6
    const s2 = v.addSource({ title: "b", type: "official_docs" }); // 0.85
    const first = await v.addClaim({ statement: "Electric vehicles reduce emissions", sourceIds: [s1.id] });
    const before = v.getClaim(first.id)!.confidence;
    await v.addClaim({ statement: "Electric vehicles reduce emissions", sourceIds: [s2.id] });
    const after = v.getClaim(first.id)!;
    expect(after.confidence).toBeGreaterThan(before); // calibrated up by corroboration
    expect(after.sourceIds).toContain(s2.id); // sources merged
    expect(v.getContradictions().length).toBe(0);
  });

  it("builds a knowledge graph: contradicts/corroborates/related edges and traversal", async () => {
    const v = new KnowledgeVault(idEmbedder());
    const s = v.addSource({ title: "a", type: "journalism" });
    const a = await v.addClaim({ statement: "Electric vehicles reduce emissions", sourceIds: [s.id] });
    const b = await v.addClaim({ statement: "Electric vehicles reduce emissions", sourceIds: [s.id] }); // corroborates a
    const c = await v.addClaim({ statement: "The wasm memory is linear", sourceIds: [s.id] });
    const d = await v.addClaim({ statement: "The wasm memory is not linear", sourceIds: [s.id] }); // contradicts c

    expect(v.relationshipCount()).toBeGreaterThan(0);
    const aKinds = v.relatedTo(a.id).map((r) => r.kind);
    expect(aKinds).toContain("corroborates");
    const cKinds = v.relatedTo(c.id).map((r) => r.kind);
    expect(cKinds).toContain("contradicts");
    // Traversal returns the actual neighbor claims.
    expect(v.relatedTo(c.id).some((r) => r.claim.id === d.id)).toBe(true);
    expect(v.relatedTo(a.id).some((r) => r.claim.id === b.id)).toBe(true);

    // Graph neighbors ride along on a query for reasoning.
    const hits = await v.query("Electric vehicles reduce emissions", 1);
    expect(hits[0]?.related?.length).toBeGreaterThan(0);
  });

  it("flags claims stale past their freshness horizon", () => {
    const base = 1_000_000_000_000;
    const claim = { freshness: "fast" as const, lastVerified: base } as never;
    expect(isStale(claim, base + FRESHNESS_HORIZON_MS.fast - 1)).toBe(false);
    expect(isStale(claim, base + FRESHNESS_HORIZON_MS.fast + 1)).toBe(true);
    const stat = { freshness: "static" as const, lastVerified: base } as never;
    expect(isStale(stat, base + 10 * FRESHNESS_HORIZON_MS.slow)).toBe(false);
  });
});

describe("parseSynthesis", () => {
  it("extracts conclusion, cited findings, and uncertainty", () => {
    const p = parseSynthesis(
      "CONCLUSION: X.\nFINDINGS:\n- Alpha [1]\n- Beta [2][3]\nUNCERTAINTY: maybe.",
      3,
      "q",
    );
    expect(p.conclusion).toBe("X.");
    expect(p.findings).toHaveLength(2);
    expect(p.findings[0]).toEqual({ text: "Alpha", cites: [1] });
    expect(p.findings[1]!.cites).toEqual([2, 3]);
    expect(p.uncertainty).toBe("maybe.");
  });

  it("returns NO findings (never fabricates a claim) when unparseable", () => {
    const p = parseSynthesis("garbage output", 2, "my question");
    expect(p.findings).toHaveLength(0); // a junk claim would pollute the Vault
    expect(p.conclusion).toContain("No usable findings");
  });

  it("drops template-echo and junk findings the small model emits", () => {
    const p = parseSynthesis(
      "CONCLUSION: Real answer here.\nFINDINGS:\n- <finding> [1]\n- *\n- A genuine fact about ants. [1]\n- finding\n- (none)",
      2,
      "q",
    );
    expect(p.findings).toHaveLength(1);
    expect(p.findings[0]!.text).toBe("A genuine fact about ants.");
  });

  it("parses labels through markdown bold and numbered bullets", () => {
    const p = parseSynthesis(
      "**CONCLUSION:** Bold answer.\n**FINDINGS:**\n1. First real fact. [1]\n2) Second real fact. [2]",
      2,
      "q",
    );
    expect(p.conclusion).toBe("Bold answer.");
    expect(p.findings.map((f) => f.text)).toEqual(["First real fact.", "Second real fact."]);
    expect(p.findings[1]!.cites).toEqual([2]);
  });

  it("derives a conclusion from findings when the CONCLUSION label is missing", () => {
    const p = parseSynthesis("FINDINGS:\n- Ants follow pheromone trails. [1]", 1, "q");
    expect(p.conclusion).toBe("Ants follow pheromone trails.");
    expect(p.conclusion).not.toContain("Findings gathered for");
  });

  it("treats an echoed instruction placeholder as no conclusion", () => {
    const p = parseSynthesis("CONCLUSION: one short paragraph\nFINDINGS:\n- A real fact about routing. [1]", 1, "q");
    expect(p.conclusion).toBe("A real fact about routing."); // placeholder ignored, derived instead
  });

  it("parses open questions and recommended next (Phase 2), dropping placeholders", () => {
    const p = parseSynthesis(
      "CONCLUSION: c.\nFINDINGS:\n- A real, cited finding. [1]\nUNCERTAINTY: u\nOPEN QUESTIONS:\n- Why?\n- (none)\nNEXT:\n- Look at X",
      1,
      "q",
    );
    expect(p.openQuestions).toEqual(["Why?"]);
    expect(p.recommendedNext).toEqual(["Look at X"]);
    expect(p.uncertainty).toBe("u");
  });
});

describe("research methodology (Phase 5 #3)", () => {
  it("classifies questions into methods", async () => {
    const { classifyMethod } = await import("../src/research/method.js");
    expect(classifyMethod("What does the peer-reviewed research say about X?")).toBe("academic");
    expect(classifyMethod("How do I implement the WebAssembly memory API?")).toBe("technical");
    expect(classifyMethod("What is the latest news on the 2026 election?")).toBe("news");
    expect(classifyMethod("Tell me about cats")).toBe("general");
  });

  it("prefers method-appropriate sources, keeping order within a bucket", async () => {
    const { preferSources } = await import("../src/research/method.js");
    const cands = [
      { url: "https://medium.com/x" }, // community
      { url: "https://arxiv.org/y" }, // peer_reviewed
      { url: "https://blog.example.com/z" }, // unknown
    ];
    const ranked = preferSources(cands, ["peer_reviewed"], classifySource);
    expect(ranked[0]!.url).toContain("arxiv"); // preferred type floated up
  });
});

describe("classifySource", () => {
  it("classifies by host", () => {
    expect(classifySource("https://nasa.gov/x")).toBe("government");
    expect(classifySource("https://arxiv.org/abs/1")).toBe("peer_reviewed");
    expect(classifySource("https://developer.mozilla.org/x")).toBe("official_docs");
    expect(classifySource("https://www.reuters.com/x")).toBe("journalism");
    expect(classifySource("https://en.wikipedia.org/x")).toBe("community");
    expect(classifySource("https://random.xyz/x")).toBe("unknown");
    expect(classifySource("not a url")).toBe("unknown");
  });
});

describe("Aeon Phase 1", () => {
  it("dispatches, researches, stores cited findings, and reports", async () => {
    const events = new EventBus();
    const seen: string[] = [];
    events.onAny((e) => e.type.startsWith("RESEARCH") && seen.push(e.type));
    const aeon = new Aeon({ embedder: bagEmbedder(), events, net: fakeNet(), model: citingModel });

    const { mission, report } = await aeon.dispatchAndRun({
      objective: "understand wasm memory",
      question: "How does WebAssembly memory work?",
      depth: 2,
    });

    expect(mission.origin).toBe("sable");
    expect(report).not.toBeNull();
    expect(report!.conclusion).toMatch(/linear memory/i);
    expect(report!.keyFindings.length).toBe(2);
    expect(report!.sources.length).toBeGreaterThan(0);
    expect(report!.claimIds.length).toBe(2);
    expect(report!.confidence).toBeGreaterThan(0);
    expect(report!.stoppedReason).toBeTruthy();

    // Findings are queryable from the Vault WITH provenance.
    const hits = await aeon.queryVault("linear memory", 3);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.sources.length).toBeGreaterThan(0);

    // The mission is marked done and the lifecycle events fired.
    expect(aeon.getMission(mission.id)!.status).toBe("done");
    expect(seen).toContain("RESEARCH_MISSION_CREATED");
    expect(seen).toContain("RESEARCH_STARTED");
    expect(seen).toContain("RESEARCH_COMPLETED");
  });

  it("produces an advisory improvement proposal from research (Phase 6, never touches code)", async () => {
    const aeon = new Aeon({ embedder: bagEmbedder(), net: fakeNet(), model: citingModel });
    const proposal = await aeon.propose({ capability: "faster local vector search" });
    expect(proposal).not.toBeNull();
    expect(proposal!.capability).toBe("faster local vector search");
    expect(proposal!.rationale).toBeTruthy();
    expect(proposal!.approach.length).toBeGreaterThan(0);
    expect(proposal!.sources.length).toBeGreaterThan(0);
    expect(proposal!.status).toBe("proposed"); // Aeon never self-accepts
    expect(aeon.listProposals()).toHaveLength(1);
    // Owner disposition is the only path forward.
    aeon.setProposalStatus(proposal!.id, "accepted");
    expect(aeon.listProposals()[0]!.status).toBe("accepted");
  });

  it("blocks gracefully with a recorded reason when the web is unavailable", async () => {
    const aeon = new Aeon({ embedder: bagEmbedder() }); // no net
    const { mission, report } = await aeon.dispatchAndRun({ objective: "o", question: "q?" });
    expect(report).toBeNull();
    expect(aeon.getMission(mission.id)!.status).toBe("needs_review");
    expect(aeon.getMission(mission.id)!.stoppedReason).toMatch(/unavailable/i);
  });

  it("survives snapshot/restore of missions + vault + reports", async () => {
    const aeon = new Aeon({ embedder: bagEmbedder(), net: fakeNet(), model: citingModel });
    await aeon.dispatchAndRun({ objective: "o", question: "How does WebAssembly memory work?" });
    const restored = new Aeon({ embedder: bagEmbedder(), snapshot: aeon.snapshot() });
    expect(restored.listMissions().length).toBe(1);
    expect(restored.listReports().length).toBe(1);
    expect(restored.vaultCounts().claims).toBeGreaterThan(0);
  });

  it("gives depth-scaled budgets", () => {
    expect(defaultBudget(1).maxSources).toBeLessThan(defaultBudget(5).maxSources);
  });
});

describe("Aeon Phase 2 pipeline", () => {
  // A model that responds by role, detected from the prompt.
  const phase2Model: ResearchModel = {
    async synthesize(prompt) {
      if (/research planner/i.test(prompt)) return "wasm linear memory model\nwasm memory pages";
      if (/Extract only the facts/i.test(prompt)) return "[1] WASM memory is a linear byte array.\n[2] Memory grows in 64KiB pages.";
      return [
        "CONCLUSION: WASM uses one linear memory.",
        "FINDINGS:",
        "- Linear byte array [1]",
        "- Grows by 64KiB pages [2]",
        "UNCERTAINTY: multi-memory may change this.",
        "OPEN QUESTIONS:",
        "- How does shared memory work?",
        "NEXT:",
        "- Investigate the multi-memory proposal",
      ].join("\n");
    },
  };

  it("plans queries, extracts evidence onto claims, and reports open questions + next", async () => {
    const { EventBus } = await import("../src/events/EventBus.js");
    const aeon = new Aeon({ embedder: bagEmbedder(), events: new EventBus(), net: fakeNet(), model: phase2Model });
    const { mission, report } = await aeon.dispatchAndRun({
      objective: "wasm memory",
      question: "How does WebAssembly memory work?",
      depth: 2,
    });
    expect(report).not.toBeNull();
    expect(report!.openQuestions).toEqual(["How does shared memory work?"]);
    expect(report!.recommendedNext).toEqual(["Investigate the multi-memory proposal"]);
    // Claims carry extracted evidence (Phase 2), not just a source pointer.
    const hits = await aeon.queryVault("linear byte array", 3);
    const claim = hits.map((h) => h.claim).find((c) => /linear byte array/i.test(c.statement));
    expect(claim?.evidence).toMatch(/linear byte array/i);
    expect(aeon.getMission(mission.id)!.status).toBe("done");
  });

  it("deep projects branch wider and children inherit depth (Phase 5 #2)", async () => {
    const deepModel: ResearchModel = {
      async synthesize(prompt) {
        if (/research planner/i.test(prompt)) return "q";
        if (/Extract only the facts/i.test(prompt)) return "[1] fact.";
        return [
          "CONCLUSION: c.",
          "FINDINGS:\n- A real, cited finding. [1]",
          "OPEN QUESTIONS:\n- What are the security implications here?\n- How does this scale in practice?\n- What alternatives exist for this?\n- Who has independently verified this?\n- What are the common failure modes?",
        ].join("\n");
      },
    };
    const aeon = new Aeon({ embedder: bagEmbedder(), net: fakeNet(), model: deepModel });
    await aeon.dispatchAndRun({ objective: "deep", question: "Seed question?", depth: 4 });
    const kids = aeon.listMissions().filter((m) => m.origin === "aeon");
    expect(kids.length).toBe(2); // quality-first: branch narrow (width capped at 2), depth carries thoroughness
    expect(kids.every((m) => m.depth === 3)).toBe(true); // children = parent depth - 1
  });

  it("generates capped, deduped follow-up missions from open questions", async () => {
    const aeon = new Aeon({ embedder: bagEmbedder(), net: fakeNet(), model: phase2Model });
    await aeon.dispatchAndRun({ objective: "o", question: "How does WebAssembly memory work?", depth: 2 });
    // The report raised an open question + a next → queued as origin "aeon".
    const followups = aeon.listMissions().filter((m) => m.origin === "aeon");
    expect(followups.length).toBeGreaterThan(0);
    expect(followups.length).toBeLessThanOrEqual(2); // capped per mission
    expect(followups.every((m) => (m.generation ?? 0) === 1)).toBe(true);
    expect(followups.every((m) => m.status === "queued")).toBe(true); // queued, not auto-run
  });
});

describe("Aeon Phase 3 scheduler", () => {
  const model: ResearchModel = {
    async synthesize(prompt) {
      if (/research planner/i.test(prompt)) return "q1";
      if (/Extract only the facts/i.test(prompt)) return "[1] fact.";
      return "CONCLUSION: c.\nFINDINGS:\n- A real, cited finding. [1]\nUNCERTAINTY: u";
    },
  };
  function make() {
    const aeon = new Aeon({ embedder: bagEmbedder(), net: fakeNet(), model });
    let busy = false;
    let clock = 1_000_000;
    const sched = new ResearchScheduler({
      aeon,
      isBusy: () => busy,
      cooldownMs: 100,
      maxPerWindow: 2,
      windowMs: 10_000,
      now: () => clock,
    });
    return { aeon, sched, setBusy: (b: boolean) => (busy = b), tickClock: (ms: number) => (clock += ms) };
  }

  it("does nothing while disabled", async () => {
    const { aeon, sched } = make();
    aeon.dispatch({ objective: "o", question: "How does WebAssembly memory work?" });
    await sched.tick();
    expect(aeon.getMission(aeon.listMissions()[0]!.id)!.status).toBe("queued");
  });

  it("yields entirely while Sable is busy", async () => {
    const { aeon, sched, setBusy } = make();
    sched.setEnabled(true);
    setBusy(true);
    aeon.dispatch({ objective: "o", question: "How does WebAssembly memory work?" });
    await sched.tick();
    expect(aeon.listMissions()[0]!.status).toBe("queued"); // untouched
  });

  it("runs a queued mission when idle + enabled, then honors cooldown and budget", async () => {
    const { aeon, sched, tickClock } = make();
    sched.setEnabled(true);
    aeon.dispatch({ objective: "o", question: "How does WebAssembly memory work?", priority: 9 });
    aeon.dispatch({ objective: "o2", question: "How does WASM grow memory?", priority: 8 });

    await sched.tick(); // runs highest-priority one
    expect(sched.status().runsInWindow).toBe(1);

    await sched.tick(); // within cooldown → no-op
    expect(sched.status().runsInWindow).toBe(1);

    tickClock(200); // past cooldown
    await sched.tick(); // runs the second
    expect(sched.status().runsInWindow).toBe(2);

    tickClock(200);
    await sched.tick(); // budget (maxPerWindow=2) exhausted → no-op
    expect(sched.status().runsInWindow).toBe(2);
  });

  it("seeds standing interests when the queue is dry, once each (Phase 5 #7)", async () => {
    const aeon = new Aeon({ embedder: bagEmbedder(), net: fakeNet(), model });
    aeon.setInterests(["quantum computing", "vector databases"]);
    const first = aeon.enqueueFromInterest();
    expect(first?.origin).toBe("aeon");
    expect(first?.question).toMatch(/quantum computing/i);
    const second = aeon.enqueueFromInterest();
    expect(second?.question).toMatch(/vector databases/i);
    expect(aeon.enqueueFromInterest()).toBeUndefined(); // both seeded, no repeats
  });

  it("re-verifies a stale claim when the follow-up queue is dry (Phase 4)", async () => {
    const aeon = new Aeon({ embedder: bagEmbedder(), net: fakeNet(), model });
    await aeon.dispatchAndRun({ objective: "o", question: "How does WebAssembly memory work?", depth: 1 });
    // Drain every queued follow-up so the normal autonomous source is empty.
    for (let i = 0; i < 20; i++) {
      const m = aeon.nextAutonomousMission();
      if (!m) break;
      await aeon.run(m.id);
    }
    expect(aeon.nextAutonomousMission()).toBeUndefined();

    // A clock far past every claim's freshness horizon makes them all stale.
    const future = Date.now() + 100 * 24 * 3600 * 1000;
    const sched = new ResearchScheduler({ aeon, isBusy: () => false, cooldownMs: 0, maxPerWindow: 99, windowMs: 1e9, now: () => future });
    sched.setEnabled(true);
    await sched.tick(); // queue dry → should enqueue + run a re-verification
    expect(aeon.listMissions().some((m) => m.verifiesClaimId)).toBe(true);
  });
});
