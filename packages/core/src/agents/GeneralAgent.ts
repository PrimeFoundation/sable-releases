import type { ModelMessage, ToolActivity } from "@sable/shared";
import type { RequestContext } from "../models/ModelProvider.js";
import type { Agent, AgentInput, AgentResult, AgentServices } from "./Agent.js";

const MAX_TOOL_ROUNDS = 4;

/**
 * The default agent. When the active provider supports tool-calling and tools
 * are registered, it lets the MODEL decide which tools to invoke, executes them
 * through the permission-guarded registry, feeds results back, and loops until
 * the model produces a final answer. Otherwise it streams a direct response.
 *
 * This logic is identical whatever the brain is — the model drives; the agent
 * only wires tools to it safely.
 */
export class GeneralAgent implements Agent {
  id = "general";
  name = "General Agent";
  description = "Handles general conversation and decides when to use tools.";
  capabilities = ["conversation", "tool-use", "system-introspection"];

  async handle(input: AgentInput, services: AgentServices): Promise<AgentResult> {
    const { provider, tools, events } = services;
    events.emit("AGENT_STARTED", { agent: this.id }, input.traceId);
    const ctx: RequestContext = { traceId: input.traceId, signal: input.signal };

    const useTools = !provider.info.demo && tools.count() > 0;
    const result = useTools
      ? await this.runWithTools(input, services, ctx)
      : await this.runDirect(input, services, ctx);

    events.emit("AGENT_COMPLETED", { agent: this.id }, input.traceId);
    return result;
  }

  /** Model-driven tool loop: the model calls tools until it can answer. */
  private async runWithTools(
    input: AgentInput,
    services: AgentServices,
    ctx: RequestContext,
  ): Promise<AgentResult> {
    const { provider, tools, logger } = services;
    const toolActivity: ToolActivity[] = [];
    const specs = tools.specs();
    const messages: ModelMessage[] = input.request.messages.map((m) => ({ role: m.role, content: m.content }));
    let model = provider.info.models[0] ?? "";
    let content = "";

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const resp = await provider.complete({ ...input.request, messages, tools: specs }, ctx);
      if (resp.model) model = resp.model;

      if (resp.toolCalls && resp.toolCalls.length > 0) {
        for (const call of resp.toolCalls) {
          const res = await tools.execute(call.name, call.arguments, { traceId: input.traceId });
          toolActivity.push({
            tool: call.name,
            status: res.ok ? "completed" : "failed",
            summary: res.ok ? undefined : res.error,
          });
          // Represent the exchange back to the model so it can use the result.
          messages.push({ role: "assistant", content: `⟶ ${call.name}(${JSON.stringify(call.arguments)})` });
          messages.push({
            role: "user",
            content: `Result of ${call.name}: ${JSON.stringify(res.ok ? res.data : { error: res.error })}`,
          });
        }
        continue;
      }

      content = resp.content;
      break;
    }

    // If the model kept calling tools until the cap, ask once for a final answer.
    if (!content) {
      const resp = await provider.complete({ ...input.request, messages }, ctx);
      content = resp.content;
      if (resp.model) model = resp.model;
    }

    logger.info("agent.completed", { agent: this.id, provider: provider.info.id, tools: toolActivity.length });
    if (input.onDelta && content) input.onDelta(content);
    return { content, provider: provider.info.id, model, toolActivity };
  }

  /** Direct response, streaming when the provider supports it (e.g. the mock). */
  private async runDirect(
    input: AgentInput,
    services: AgentServices,
    ctx: RequestContext,
  ): Promise<AgentResult> {
    const { provider, logger } = services;

    if (provider.stream && input.onDelta) {
      let content = "";
      let model = provider.info.models[0] ?? "";
      for await (const chunk of provider.stream(input.request, ctx)) {
        if (chunk.delta) {
          content += chunk.delta;
          input.onDelta(chunk.delta);
        }
        if (chunk.model) model = chunk.model;
      }
      logger.info("agent.completed", { agent: this.id, provider: provider.info.id, streamed: true });
      return { content, provider: provider.info.id, model, toolActivity: [] };
    }

    const response = await provider.complete(input.request, ctx);
    logger.info("agent.completed", { agent: this.id, provider: response.provider });
    return {
      content: response.content,
      provider: response.provider,
      model: response.model,
      toolActivity: [],
    };
  }
}
