import { describe, it, expect } from "vitest";
import { KnowledgeRouter, type RouterHit } from "../src/research/KnowledgeRouter.js";

const mk = (over: Partial<RouterHit>): RouterHit => ({ statement: "x", confidence: 0.8, kind: "claim", stale: false, ...over });

describe("KnowledgeRouter — recall vs new research", () => {
  it("answers from existing knowledge when it's fresh and confident (spends no budget)", async () => {
    const r = new KnowledgeRouter({ lookup: async () => [mk({ confidence: 0.8 })] });
    const res = await r.route("what is X?");
    expect(res.decision).toBe("answer");
    expect(res.confident).toHaveLength(1);
  });

  it("researches a GAP — nothing relevant is known", async () => {
    const r = new KnowledgeRouter({ lookup: async () => [] });
    const res = await r.route("what is Y?");
    expect(res.decision).toBe("research");
    expect(res.reason).toContain("gap");
  });

  it("researches to REFRESH known-but-stale knowledge", async () => {
    const r = new KnowledgeRouter({ lookup: async () => [mk({ confidence: 0.9, stale: true })] });
    const res = await r.route("latest on Z?");
    expect(res.decision).toBe("research");
    expect(res.reason).toContain("stale");
  });

  it("researches to DEEPEN weakly-held knowledge (below the confidence bar)", async () => {
    const r = new KnowledgeRouter({ lookup: async () => [mk({ confidence: 0.3 })] });
    const res = await r.route("how does W work?");
    expect(res.decision).toBe("research");
    expect(res.reason).toContain("weakly");
  });

  it("respects a custom confidence bar", async () => {
    const hit = [mk({ confidence: 0.6 })];
    expect((await new KnowledgeRouter({ lookup: async () => hit, minConfidence: 0.55 }).route("q")).decision).toBe("answer");
    expect((await new KnowledgeRouter({ lookup: async () => hit, minConfidence: 0.7 }).route("q")).decision).toBe("research");
  });

  it("treats a failing lookup as a gap (never throws)", async () => {
    const r = new KnowledgeRouter({ lookup: async () => { throw new Error("vault down"); } });
    const res = await r.route("q");
    expect(res.decision).toBe("research");
  });
});
