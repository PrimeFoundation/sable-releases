import { describe, it, expect, vi } from "vitest";
import type { EmbeddingProvider } from "../src/embeddings/EmbeddingProvider.js";
import type { ResearchNet, ResearchModel } from "../src/research/ResearchRunner.js";
import { KnowledgeVault } from "../src/research/KnowledgeVault.js";
import { Aeon } from "../src/research/Aeon.js";
import { ResearchScheduler } from "../src/research/ResearchScheduler.js";

function bagEmbedder(): EmbeddingProvider {
  return {
    id: "bag",
    async embed(texts) {
      return texts.map((t) => {
        const w = new Set(t.toLowerCase().split(/\W+/).filter(Boolean));
        return ["memory", "agent", "vector", "fact", "wasm"].map((v) => (w.has(v) ? 1 : 0));
      });
    },
  };
}
function fakeNet(): ResearchNet {
  return {
    async webSearch() {
      return [{ title: "S", url: "https://developer.mozilla.org/x" }];
    },
    async fetchUrl(url) {
      return { ok: true, title: url, text: "Some page text about the topic." };
    },
  };
}
/** Model that proposes questions when asked to be curious. */
const curiosityModel: ResearchModel = {
  async synthesize() {
    return "What is the mechanism behind memory growth?\nHow does the agent vector connect to recall?\nWhy does this fact hold?";
  },
};

/** An Aeon seeded (via snapshot) with N claims, so curiosity has a base to work from. */
async function aeonWithClaims(n: number, model?: ResearchModel): Promise<Aeon> {
  const v = new KnowledgeVault(bagEmbedder());
  const s = v.addSource({ title: "x", type: "primary" });
  for (let i = 0; i < n; i++) await v.addClaim({ statement: `fact ${i} about memory and agent vector`, sourceIds: [s.id] });
  return new Aeon({ embedder: bagEmbedder(), net: fakeNet(), model, snapshot: { missions: [], vault: v.snapshot(), reports: [] } });
}

describe("Aeon curiosity — self-directed questions", () => {
  it("poses new questions from what it knows and enqueues them to research", async () => {
    const aeon = await aeonWithClaims(14, curiosityModel);
    const before = aeon.pendingMissions();
    const first = await aeon.enqueueCuriosity();
    expect(first).toBeDefined();
    expect(aeon.pendingMissions()).toBe(before + 3); // three self-directed missions queued
    // The queued questions are Aeon-origin, deep (depth 4).
    const next = aeon.nextAutonomousMission();
    expect(next?.origin).toBe("aeon");
    expect(next?.depth).toBe(4);
  });

  it("needs a model — no model, no curiosity", async () => {
    const aeon = await aeonWithClaims(14); // no model
    expect(await aeon.enqueueCuriosity()).toBeUndefined();
  });

  it("needs a base of knowledge first (guards against thin curiosity)", async () => {
    const aeon = await aeonWithClaims(3, curiosityModel); // below MIN_CLAIMS_FOR_CURIOSITY
    expect(await aeon.enqueueCuriosity()).toBeUndefined();
  });

  it("does not re-ask the same questions (dedup)", async () => {
    const aeon = await aeonWithClaims(14, curiosityModel);
    await aeon.enqueueCuriosity();
    const afterFirst = aeon.pendingMissions();
    const again = await aeon.enqueueCuriosity(); // same model output → all dupes
    expect(again).toBeUndefined();
    expect(aeon.pendingMissions()).toBe(afterFirst);
  });
});

describe("Research scheduler — a hung mission never freezes the loop (watchdog)", () => {
  it("recovers after a mission hangs, and dispatches again", async () => {
    vi.useFakeTimers();
    try {
      let runCalls = 0;
      const hungAeon = {
        run: () => {
          runCalls++;
          return new Promise<void>(() => {}); // never resolves — a hang
        },
        nextAutonomousMission: () => ({ id: `m${runCalls}`, question: "q" }),
        enqueueContradictionResolution: () => undefined,
        enqueueFocusFollowup: () => undefined,
        enqueueUnderstandingGap: () => undefined,
        enqueueReverification: () => undefined,
        enqueueFromInterest: () => undefined,
        enqueueCuriosity: async () => undefined,
        formHypothesis: async () => undefined,
        consolidate: async () => undefined,
        forget: () => ({ faded: 0, forgotten: 0 }),
        findAssociation: async () => undefined,
        studyInternally: async () => {},
        tickFocus: () => {},
        pendingMissions: () => 1,
      };
      const sched = new ResearchScheduler({
        aeon: hungAeon as unknown as Aeon,
        isBusy: () => false,
        cooldownMs: 0,
        maxPerWindow: 99,
        windowMs: 1e9,
      });
      sched.setEnabled(true);

      const first = sched.tick(); // starts a hung mission
      await vi.advanceTimersByTimeAsync(15 * 60_000 + 1000); // watchdog fires
      await first;
      expect(runCalls).toBe(1);

      // Loop recovered: a second tick dispatches again (was NOT stuck on `running`).
      const second = sched.tick();
      await vi.advanceTimersByTimeAsync(15 * 60_000 + 1000);
      await second;
      expect(runCalls).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
