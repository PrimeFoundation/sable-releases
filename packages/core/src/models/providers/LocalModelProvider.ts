import type {
  ModelProviderInfo,
  ModelRequest,
  ModelResponse,
  ProviderConfig,
  ProviderStatus,
} from "@sable/shared";
import { ProviderNotReadyError, type ModelProvider, type RequestContext } from "../ModelProvider.js";

/**
 * Local / self-hosted models exposed via an OpenAI-compatible endpoint
 * (Ollama, LM Studio, vLLM, llama.cpp server, …). Inert until an endpoint
 * is configured. This is also the seam a future `sable-native` model plugs into.
 */
export class LocalModelProvider implements ModelProvider {
  readonly info: ModelProviderInfo = {
    id: "local",
    label: "Local Model",
    requiresApiKey: false,
    models: ["local"],
    demo: false,
  };

  private endpoint?: string;
  private model = "local";

  configure(config: ProviderConfig): void {
    if (config.endpoint !== undefined) this.endpoint = config.endpoint;
    if (config.model) this.model = config.model;
  }

  isReady(): boolean {
    return Boolean(this.endpoint);
  }

  status(): ProviderStatus {
    return this.endpoint ? "ready" : "unconfigured";
  }

  async complete(req: ModelRequest, ctx?: RequestContext): Promise<ModelResponse> {
    if (!this.endpoint) throw new ProviderNotReadyError(this.info.id, "no endpoint configured");

    const res = await fetch(this.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: this.model,
        messages: [
          ...(req.system ? [{ role: "system", content: req.system }] : []),
          ...req.messages.map((m) => ({ role: m.role, content: m.content })),
        ],
        temperature: req.temperature ?? 0.7,
        stream: false,
      }),
      signal: ctx?.signal,
    });

    if (!res.ok) throw new Error(`Local model request failed: ${res.status}`);
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    return {
      content: data.choices?.[0]?.message?.content ?? "",
      provider: this.info.id,
      model: this.model,
      finishReason: "stop",
    };
  }
}
