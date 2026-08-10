import type { ToolActivity } from "@sable/shared";
import type { Agent, AgentInput, AgentResult, AgentServices } from "./Agent.js";

/**
 * The default agent. It optionally consults the system_status tool, then asks
 * the active model provider to produce a response. Whatever the provider is —
 * mock today, a real model tomorrow — this logic is unchanged.
 */
export class GeneralAgent implements Agent {
  id = "general";
  name = "General Agent";
  description = "Handles general conversation and routes to tools when useful.";
  capabilities = ["conversation", "system-introspection"];

  async handle(input: AgentInput, services: AgentServices): Promise<AgentResult> {
    const { provider, tools, events, logger } = services;
    const toolActivity: ToolActivity[] = [];

    events.emit("AGENT_STARTED", { agent: this.id }, input.traceId);

    // Simple, transparent tool-use heuristic for v0.1. A real agent would let
    // the model decide via tool-calling; the plumbing is already here.
    if (/\b(status|health|diagnostic|telemetry)\b/i.test(input.userText) && tools.get("system_status")) {
      const res = await tools.execute("system_status", { verbose: false }, { traceId: input.traceId });
      toolActivity.push({
        tool: "system_status",
        status: res.ok ? "completed" : "failed",
        summary: res.ok ? "Read live system status" : res.error,
      });
    }

    const response = await provider.complete(input.request, {
      traceId: input.traceId,
      signal: input.signal,
    });

    logger.info("agent.completed", { agent: this.id, provider: response.provider });
    events.emit("AGENT_COMPLETED", { agent: this.id }, input.traceId);

    return {
      content: response.content,
      provider: response.provider,
      model: response.model,
      toolActivity,
    };
  }
}
