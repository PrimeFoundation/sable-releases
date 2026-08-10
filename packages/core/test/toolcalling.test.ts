import { describe, it, expect } from "vitest";
import { z } from "zod";
import type { ModelResponse } from "@sable/shared";
import { zodToJsonSchema } from "../src/tools/jsonSchema.js";
import { EventBus } from "../src/events/EventBus.js";
import { Logger } from "../src/logging/Logger.js";
import { PermissionManager } from "../src/permissions/PermissionManager.js";
import { ToolRegistry } from "../src/tools/ToolRegistry.js";
import { SystemStatusTool } from "../src/tools/SystemStatusTool.js";
import { GeneralAgent } from "../src/agents/GeneralAgent.js";
import type { ModelProvider } from "../src/models/ModelProvider.js";

describe("zodToJsonSchema", () => {
  it("converts an object with an optional boolean", () => {
    const schema = zodToJsonSchema(z.object({ verbose: z.boolean().optional() }));
    expect(schema).toEqual({ type: "object", properties: { verbose: { type: "boolean" } } });
  });
  it("marks non-optional fields as required and handles enums", () => {
    const schema = zodToJsonSchema(z.object({ mode: z.enum(["a", "b"]), n: z.number().optional() }));
    expect(schema).toMatchObject({
      type: "object",
      properties: { mode: { type: "string", enum: ["a", "b"] }, n: { type: "number" } },
      required: ["mode"],
    });
  });
});

/** A provider that plays back a scripted sequence of responses. */
function scripted(script: Partial<ModelResponse>[]): ModelProvider {
  let i = 0;
  return {
    info: { id: "scripted", label: "Scripted", requiresApiKey: false, models: ["m"], demo: false },
    configure() {},
    isReady: () => true,
    status: () => "ready",
    async complete() {
      const r = script[Math.min(i++, script.length - 1)]!;
      return {
        content: r.content ?? "",
        provider: "scripted",
        model: "m",
        finishReason: r.toolCalls?.length ? "tool_calls" : "stop",
        toolCalls: r.toolCalls,
      };
    },
  };
}

function harness() {
  const events = new EventBus();
  const permissions = new PermissionManager(events);
  const tools = new ToolRegistry(events, permissions);
  tools.register(new SystemStatusTool(() => ({ core: { online: true }, model: {}, system: {} })));
  return { events, tools, logger: new Logger([]) };
}

describe("GeneralAgent model-driven tool-calling", () => {
  it("executes a model-requested tool, feeds the result back, then answers", async () => {
    const { events, tools, logger } = harness();
    const provider = scripted([
      { toolCalls: [{ name: "system_status", arguments: { verbose: false } }] },
      { content: "All systems are online." },
    ]);
    const agent = new GeneralAgent();

    const result = await agent.handle(
      { request: { messages: [{ role: "user", content: "how are things?" }] }, userText: "how are things?" },
      { provider, tools, events, logger },
    );

    expect(result.content).toBe("All systems are online.");
    expect(result.toolActivity).toHaveLength(1);
    expect(result.toolActivity[0]).toMatchObject({ tool: "system_status", status: "completed" });
  });

  it("answers directly when the model requests no tools", async () => {
    const { events, tools, logger } = harness();
    const provider = scripted([{ content: "Hello." }]);
    const agent = new GeneralAgent();
    const result = await agent.handle(
      { request: { messages: [{ role: "user", content: "hi" }] }, userText: "hi" },
      { provider, tools, events, logger },
    );
    expect(result.content).toBe("Hello.");
    expect(result.toolActivity).toHaveLength(0);
  });
});
