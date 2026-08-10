import type {
  ModelProviderInfo,
  ModelRequest,
  ModelResponse,
  ProviderConfig,
  ProviderStatus,
} from "@sable/shared";
import { ProviderNotReadyError, type ModelProvider, type RequestContext } from "../ModelProvider.js";

/**
 * Real OpenAI Chat Completions provider. Inert until an API key is configured,
 * so v0.1 stays fully offline by default. Demonstrates that a live provider
 * drops in behind ModelProvider with zero changes to Sable Core.
 */
export class OpenAIProvider implements ModelProvider {
  readonly info: ModelProviderInfo = {
    id: "openai",
    label: "OpenAI",
    requiresApiKey: true,
    models: ["gpt-4o", "gpt-4o-mini"],
    demo: false,
  };

  private apiKey?: string;
  private endpoint = "https://api.openai.com/v1/chat/completions";
  private model = "gpt-4o-mini";

  configure(config: ProviderConfig): void {
    if (config.apiKey !== undefined) this.apiKey = config.apiKey;
    if (config.endpoint) this.endpoint = config.endpoint;
    if (config.model) this.model = config.model;
  }

  isReady(): boolean {
    return Boolean(this.apiKey);
  }

  status(): ProviderStatus {
    return this.apiKey ? "ready" : "unconfigured";
  }

  async complete(req: ModelRequest, ctx?: RequestContext): Promise<ModelResponse> {
    if (!this.apiKey) throw new ProviderNotReadyError(this.info.id, "missing API key");

    const messages = [
      ...(req.system ? [{ role: "system", content: req.system }] : []),
      ...req.messages.map((m) => ({ role: m.role, content: m.content })),
    ];

    const res = await fetch(this.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        messages,
        temperature: req.temperature ?? 0.7,
        max_tokens: req.maxTokens,
      }),
      signal: ctx?.signal,
    });

    if (!res.ok) {
      throw new Error(`OpenAI request failed: ${res.status} ${res.statusText}`);
    }
    const data = (await res.json()) as {
      choices: { message: { content: string }; finish_reason: string }[];
      usage?: { prompt_tokens: number; completion_tokens: number };
    };
    const choice = data.choices[0];
    return {
      content: choice?.message?.content ?? "",
      provider: this.info.id,
      model: this.model,
      finishReason: choice?.finish_reason === "length" ? "length" : "stop",
      usage: {
        promptTokens: data.usage?.prompt_tokens,
        completionTokens: data.usage?.completion_tokens,
      },
    };
  }
}
