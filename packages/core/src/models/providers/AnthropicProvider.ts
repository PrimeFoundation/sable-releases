import type {
  ModelProviderInfo,
  ModelRequest,
  ModelResponse,
  ProviderConfig,
  ProviderStatus,
} from "@sable/shared";
import { ProviderNotReadyError, type ModelProvider, type RequestContext } from "../ModelProvider.js";

/**
 * Real Anthropic Messages API provider. Inert until an API key is configured.
 */
export class AnthropicProvider implements ModelProvider {
  readonly info: ModelProviderInfo = {
    id: "anthropic",
    label: "Anthropic",
    requiresApiKey: true,
    models: ["claude-sonnet-5", "claude-opus-5", "claude-haiku-4-5-20251001"],
    demo: false,
  };

  private apiKey?: string;
  private endpoint = "https://api.anthropic.com/v1/messages";
  private model = "claude-sonnet-5";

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

    const res = await fetch(this.endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: req.maxTokens ?? 1024,
        temperature: req.temperature ?? 0.7,
        system: req.system,
        messages: req.messages
          .filter((m) => m.role === "user" || m.role === "assistant")
          .map((m) => ({ role: m.role, content: m.content })),
      }),
      signal: ctx?.signal,
    });

    if (!res.ok) {
      throw new Error(`Anthropic request failed: ${res.status} ${res.statusText}`);
    }
    const data = (await res.json()) as {
      content: { type: string; text?: string }[];
      stop_reason: string;
      usage?: { input_tokens: number; output_tokens: number };
    };
    const text = data.content.filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
    return {
      content: text,
      provider: this.info.id,
      model: this.model,
      finishReason: data.stop_reason === "max_tokens" ? "length" : "stop",
      usage: {
        promptTokens: data.usage?.input_tokens,
        completionTokens: data.usage?.output_tokens,
      },
    };
  }
}
