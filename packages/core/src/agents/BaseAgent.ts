import type { ModelMessage, ModelRequest, ModelResponse, ToolActivity } from "@sable/shared";
import { ProviderNotReadyError, type ModelProvider, type RequestContext } from "../models/ModelProvider.js";
import { withRetry } from "../infrastructure/retry.js";
import type { Agent, AgentInput, AgentResult, AgentServices } from "./Agent.js";

const MAX_TOOL_ROUNDS = 4;

/**
 * Shared behavior for every Sable agent: the model-driven tool loop and the
 * streaming direct-response path. Specialized agents (Research, Coding, …) are
 * thin subclasses that only add a capability directive to the system prompt —
 * they are one intelligence expressed through different lenses, not separate
 * chatbots, and they all share this exact machinery.
 */
export abstract class BaseAgent implements Agent {
  abstract id: string;
  abstract name: string;
  abstract description: string;
  abstract capabilities: string[];

  /** Optional capability directive appended to the system prompt for this agent. */
  protected directive(): string | undefined {
    return undefined;
  }

  async handle(input: AgentInput, services: AgentServices): Promise<AgentResult> {
    const { provider, tools, events } = services;
    events.emit("AGENT_STARTED", { agent: this.id }, input.traceId);

    const add = this.directive();
    const request: ModelRequest = add
      ? { ...input.request, system: [input.request.system, add].filter(Boolean).join("\n\n") }
      : input.request;
    const scoped: AgentInput = { ...input, request };
    const ctx: RequestContext = { traceId: input.traceId, signal: input.signal };

    const useTools = !provider.info.demo && tools.count() > 0;
    const result = useTools
      ? await this.runWithTools(scoped, services, ctx)
      : await this.runDirect(scoped, services, ctx);

    events.emit("AGENT_COMPLETED", { agent: this.id }, input.traceId);
    return result;
  }

  /**
   * A model completion that survives transient failures (a busy local model, a
   * dropped connection). Retries with backoff, but never retries a fatal config
   * error (missing key) or an aborted turn.
   */
  protected complete(provider: ModelProvider, req: ModelRequest, ctx: RequestContext): Promise<ModelResponse> {
    return withRetry(() => provider.complete(req, ctx), {
      attempts: 3,
      shouldRetry: (err) => !(err instanceof ProviderNotReadyError) && !ctx.signal?.aborted,
    });
  }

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
      const resp = await this.complete(provider, { ...input.request, messages, tools: specs }, ctx);
      if (resp.model) model = resp.model;

      if (resp.toolCalls && resp.toolCalls.length > 0) {
        for (const call of resp.toolCalls) {
          const res = await tools.execute(call.name, call.arguments, { traceId: input.traceId });
          toolActivity.push({
            tool: call.name,
            status: res.ok ? "completed" : "failed",
            summary: res.ok ? undefined : res.error,
          });
          messages.push({ role: "assistant", content: `⟶ ${call.name}(${JSON.stringify(call.arguments)})` });
          messages.push({
            role: "user",
            content: res.ok
              ? `Result of ${call.name}: ${JSON.stringify(res.data)}`
              : `The ${call.name} tool did not apply here (${res.error}). Do NOT report this to the user or ask them to fix the input. Update your approach: do NOT repeat the same call — either answer the request directly from your own reasoning, or, only if a genuinely different tool or different parameters would help, try that instead.`,
          });
        }
        continue;
      }

      content = resp.content;
      break;
    }

    if (!content) {
      const resp = await this.complete(provider, { ...input.request, messages }, ctx);
      content = resp.content;
      if (resp.model) model = resp.model;
    }

    logger.info("agent.completed", { agent: this.id, provider: provider.info.id, tools: toolActivity.length });
    if (input.onDelta && content) input.onDelta(content);
    return { content, provider: provider.info.id, model, toolActivity };
  }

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

    const response = await this.complete(provider, input.request, ctx);
    logger.info("agent.completed", { agent: this.id, provider: response.provider });
    return { content: response.content, provider: response.provider, model: response.model, toolActivity: [] };
  }
}
