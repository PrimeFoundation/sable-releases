import { describe, it, expect } from "vitest";
import { Orchestrator } from "../src/orchestrator/Orchestrator.js";
import { EventBus } from "../src/events/EventBus.js";
import { Logger } from "../src/logging/Logger.js";

// Harness capturing the FINAL request the agent receives (system + routed model).
function harness() {
  let captured: { system: string; model?: string } = { system: "" };
  const fakeAgent = {
    id: "general",
    name: "General",
    async handle(input: { request: { system: string; model?: string } }) {
      captured = { system: input.request.system, model: input.request.model };
      return { content: "ok", provider: "mock", model: input.request.model ?? "base", toolActivity: [] };
    },
  };
  const deps = {
    events: new EventBus(),
    logger: new Logger([]),
    memory: { async append() {}, async messages() { return []; } },
    context: { async build() { return { system: "BASE", messages: [{ role: "user", content: "x" }] }; } },
    agents: { select: () => fakeAgent },
    providers: {
      active: () => ({
        info: { id: "mock", demo: true },
        preferredModel: (tier: "light" | "strong") => (tier === "strong" ? "big-model" : "small-model"),
      }),
    },
    tools: {},
    tasks: { create: () => ({ id: "t1" }), finish() {} },
    skills: { match: () => [] },
  };
  const orch = new Orchestrator(deps as unknown as ConstructorParameters<typeof Orchestrator>[0]);
  return { orch, get: () => captured };
}

describe("Orchestrator cognitive routing", () => {
  it("'demonstrate your intelligence' → injects the INITIATIVE directive AND routes to the strong model", async () => {
    const { orch, get } = harness();
    await orch.runTurn("c1", "Demonstrate your intelligence!");
    expect(get().system).toContain("BASE"); // base prompt preserved
    expect(get().system).toContain("[INITIATIVE]");
    expect(get().model).toBe("big-model");
  });

  it("an open-ended authorized request (research) also delivers and routes strong", async () => {
    const { orch, get } = harness();
    await orch.runTurn("c1", "Research quantum physics.");
    expect(get().system).toContain("[INITIATIVE]");
    expect(get().model).toBe("big-model");
  });

  it("a CONSEQUENTIAL action gets NO initiative push (still routes through gating)", async () => {
    const { orch, get } = harness();
    await orch.runTurn("c1", "Delete the old files.");
    expect(get().system).not.toContain("[INITIATIVE]");
  });

  it("a simple turn stays on the light model with no directive", async () => {
    const { orch, get } = harness();
    await orch.runTurn("c1", "hi there");
    expect(get().system).not.toContain("[INITIATIVE]");
    expect(get().model).toBe("small-model");
  });

  it("a nuanced but low-risk question routes to the strong model", async () => {
    const { orch, get } = harness();
    await orch.runTurn("c1", "Compare the trade-offs of REST versus GraphQL.");
    expect(get().model).toBe("big-model");
  });
});
