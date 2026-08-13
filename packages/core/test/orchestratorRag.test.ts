import { describe, it, expect } from "vitest";
import { Orchestrator, type RetrievedPassage } from "../src/orchestrator/Orchestrator.js";
import { EventBus } from "../src/events/EventBus.js";
import { Logger } from "../src/logging/Logger.js";

/**
 * Ambient RAG: the Orchestrator must ground a turn in retrieved passages that
 * clear the relevance floor, cite them by number, and drop the ones below it —
 * all without a tool call. These tests stub the pipeline down to just what
 * runTurn touches so the retrieval-injection logic is exercised in isolation.
 */
function harness(retrieve?: (q: string) => Promise<RetrievedPassage[]>) {
  const events = new EventBus();
  let capturedSystem = "";
  const knowledgeEvents: unknown[] = [];
  events.on("KNOWLEDGE_RETRIEVED", (e) => knowledgeEvents.push(e.payload));

  const fakeAgent = {
    id: "general",
    name: "General",
    async handle(input: { request: { system: string } }) {
      capturedSystem = input.request.system; // capture the final, augmented prompt
      return { content: "ok", provider: "mock", model: "mock", toolActivity: [] };
    },
  };

  const deps = {
    events,
    logger: new Logger([]),
    memory: { async append() {}, async messages() { return []; } },
    context: { async build() { return { system: "BASE", messages: [{ role: "user", content: "hi" }] }; } },
    agents: { select: () => fakeAgent },
    providers: { active: () => ({ info: { id: "mock", demo: true } }) },
    tools: {},
    tasks: { create: () => ({ id: "t1" }), finish() {} },
    skills: { match: () => [] },
    retrieve,
  };

  // The stubs intentionally implement only the surface runTurn uses.
  const orch = new Orchestrator(deps as unknown as ConstructorParameters<typeof Orchestrator>[0]);
  return { orch, getSystem: () => capturedSystem, knowledgeEvents };
}

describe("Orchestrator ambient RAG", () => {
  it("injects above-threshold passages with numbered citations and a grounding header", async () => {
    const { orch, getSystem, knowledgeEvents } = harness(async () => [
      { text: "The vault code is 4821.", source: "secrets.md", docId: "secrets", score: 0.82 },
    ]);
    const reply = await orch.runTurn("c1", "what is the vault code");
    const sys = getSystem();
    expect(sys).toContain("BASE"); // original prompt preserved
    expect(sys).toContain("Knowledge (from the owner's documents and Aeon's prior research)");
    expect(sys).toContain("[1] (secrets.md)");
    expect(sys).toContain("The vault code is 4821.");
    expect(knowledgeEvents).toHaveLength(1);
    expect((knowledgeEvents[0] as { count: number }).count).toBe(1);
    // The sources are surfaced on the reply so the UI can show provenance.
    expect(reply.metadata?.knowledge).toEqual(["secrets.md"]);
  });

  it("drops passages below the relevance floor", async () => {
    const { orch, getSystem, knowledgeEvents } = harness(async () => [
      { text: "Strongly relevant passage.", source: "a", docId: "a", score: 0.9 },
      { text: "Barely-related noise.", source: "b", docId: "b", score: 0.12 },
    ]);
    await orch.runTurn("c1", "q");
    const sys = getSystem();
    expect(sys).toContain("Strongly relevant passage.");
    expect(sys).not.toContain("Barely-related noise.");
    expect((knowledgeEvents[0] as { count: number }).count).toBe(1);
  });

  it("leaves the prompt untouched when nothing clears the floor", async () => {
    const { orch, getSystem, knowledgeEvents } = harness(async () => [
      { text: "unrelated", source: "b", docId: "b", score: 0.1 },
    ]);
    await orch.runTurn("c1", "q");
    // No RAG grounding injected (the cognitive VOICE directive is orthogonal).
    expect(getSystem()).toContain("BASE");
    expect(getSystem()).not.toContain("Knowledge (from");
    expect(knowledgeEvents).toHaveLength(0);
  });

  it("proceeds normally when no retriever is configured", async () => {
    const { orch, getSystem, knowledgeEvents } = harness(undefined);
    await orch.runTurn("c1", "q");
    expect(getSystem()).toContain("BASE");
    expect(getSystem()).not.toContain("Knowledge (from");
    expect(knowledgeEvents).toHaveLength(0);
  });

  it("survives a retrieval error without failing the turn", async () => {
    const { orch, getSystem } = harness(async () => {
      throw new Error("embedder down");
    });
    const reply = await orch.runTurn("c1", "q");
    expect(reply.content).toBe("ok"); // turn still completed
    expect(getSystem()).toContain("BASE");
    expect(getSystem()).not.toContain("Knowledge (from");
  });
});
