import type {
  ModelProviderInfo,
  ModelRequest,
  ModelResponse,
  ModelResponseChunk,
  ProviderConfig,
  ProviderStatus,
} from "@sable/shared";
import { ProviderNotReadyError, type ModelProvider, type RequestContext } from "../ModelProvider.js";

/**
 * Sable's first real brain: a local model served by Ollama on the user's own
 * machine. Free, private, offline, always-on — the right substrate for an AI
 * that thinks continuously and improves itself. Talks to Ollama's native
 * /api/chat with true token streaming.
 *
 * Nothing above the ModelProvider seam knows this is local rather than a cloud
 * model; swapping to Anthropic later is a config change, not a rewrite.
 */
export class OllamaProvider implements ModelProvider {
  readonly info: ModelProviderInfo = {
    id: "ollama",
    label: "Local · Ollama",
    requiresApiKey: false,
    // Ordered small→large (the cognitive router maps "light"→first, "strong"→last).
    // 7B is the conversational BASELINE (#25: it follows the persona/register far more
    // reliably than 3B); 3B stays as the "light" tier for latency-trivial turns (greetings,
    // arithmetic) where register is enforced by the VOICE directive regardless of size.
    models: ["qwen2.5:3b", "qwen2.5:7b"],
    demo: false,
  };

  private endpoint = "http://127.0.0.1:11434";
  private model = "qwen2.5:7b";
  private lastHealthy = false;
  /** Models confirmed installed by the last health probe — the basis for safe routing. */
  private availableModels: string[] = [];
  /**
   * How long Ollama keeps a used model resident after a request. Held long (not the 5-min
   * default) so a model routed to for one turn — especially the heavier "strong" model — is
   * still warm on the next turn, instead of paying a multi-GB cold-load penalty each time a
   * complex request comes in after a simple one. Configurable; "-1" keeps it resident.
   */
  private keepAlive: string = "30m";

  configure(config: ProviderConfig): void {
    if (config.endpoint) this.endpoint = config.endpoint.replace(/\/$/, "");
    if (config.model) this.model = config.model;
    const ka = (config as { keepAlive?: string }).keepAlive;
    if (ka) this.keepAlive = ka;
  }

  /** Reflects the most recent health probe (see checkHealth). */
  isReady(): boolean {
    return this.lastHealthy;
  }

  status(): ProviderStatus {
    return this.lastHealthy ? "ready" : "error";
  }

  get activeModel(): string {
    return this.model;
  }

  /** The model to use for a cognitive tier: the lightest configured model for "light", the
   *  heaviest for "strong" (info.models is ordered small→large). Names come from the
   *  provider's own list, so nothing is hard-coded in the orchestrator. */
  preferredModel(tier: "light" | "strong"): string | undefined {
    const list = this.info.models;
    if (list.length === 0) return undefined;
    return tier === "light" ? list[0] : list[list.length - 1];
  }

  /** An installed vision-capable model, if any — used to answer image turns accurately. */
  visionModel(): string | undefined {
    const isVision = (m: string) => /vl\b|-vl|vision|llava|moondream|minicpm-?v|bakllava|llama3\.2-vision|gemma3/i.test(m);
    return this.availableModels.find(isVision) ?? this.info.models.find(isVision);
  }

  /** Resolve a per-turn model override safely: honor req.model only if it's actually
   *  installed (per the last health probe), else fall back to the configured model. */
  private resolveModel(reqModel?: string): string {
    if (reqModel && (this.availableModels.length === 0 || this.availableModels.includes(reqModel))) return reqModel;
    return this.model;
  }

  /** Probe the Ollama server and confirm the configured model is installed.
   *  Bounded by a timeout so a busy Ollama (e.g. pulling a model) can never hang
   *  startup — the caller treats a timeout as "not ready" and moves on. */
  async checkHealth(signal?: AbortSignal): Promise<{ up: boolean; hasModel: boolean; models: string[] }> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    const onAbort = () => ctrl.abort();
    signal?.addEventListener("abort", onAbort);
    try {
      const res = await fetch(`${this.endpoint}/api/tags`, { signal: ctrl.signal });
      if (!res.ok) {
        this.lastHealthy = false;
        return { up: false, hasModel: false, models: [] };
      }
      const data = (await res.json()) as { models?: { name: string }[] };
      const models = (data.models ?? []).map((m) => m.name);
      this.availableModels = models;
      const hasModel = models.includes(this.model) || models.some((m) => m.startsWith(this.model.split(":")[0]!));
      this.lastHealthy = hasModel;
      return { up: true, hasModel, models };
    } catch {
      this.lastHealthy = false;
      return { up: false, hasModel: false, models: [] };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }

  async complete(req: ModelRequest, ctx?: RequestContext): Promise<ModelResponse> {
    const model = this.resolveModel(req.model);
    const res = await fetch(`${this.endpoint}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: this.toOllamaMessages(req),
        stream: false,
        keep_alive: this.keepAlive, // keep the (possibly heavy) routed model warm between turns
        options: this.options(req),
        ...(req.tools?.length ? { tools: this.toOllamaTools(req.tools) } : {}),
      }),
      signal: ctx?.signal,
    });
    if (!res.ok) {
      this.lastHealthy = false;
      throw new Error(`Ollama request failed: ${res.status} ${res.statusText}`);
    }
    this.lastHealthy = true;
    const data = (await res.json()) as {
      message?: { content?: string; tool_calls?: { function?: { name?: string; arguments?: unknown } }[] };
      prompt_eval_count?: number;
      eval_count?: number;
      done_reason?: string;
    };
    const toolCalls = (data.message?.tool_calls ?? [])
      .map((t) => ({
        name: t.function?.name ?? "",
        arguments: (t.function?.arguments as Record<string, unknown>) ?? {},
      }))
      .filter((t) => t.name);
    return {
      content: data.message?.content ?? "",
      provider: this.info.id,
      model,
      finishReason: toolCalls.length ? "tool_calls" : data.done_reason === "length" ? "length" : "stop",
      usage: { promptTokens: data.prompt_eval_count, completionTokens: data.eval_count },
      ...(toolCalls.length ? { toolCalls } : {}),
    };
  }

  private toOllamaTools(tools: NonNullable<ModelRequest["tools"]>): unknown[] {
    return tools.map((t) => ({
      type: "function",
      function: { name: t.name, description: t.description, parameters: t.parameters },
    }));
  }

  /** True token streaming over Ollama's newline-delimited JSON stream. */
  async *stream(req: ModelRequest, ctx?: RequestContext): AsyncIterable<ModelResponseChunk> {
    const model = this.resolveModel(req.model);
    const res = await fetch(`${this.endpoint}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: this.toOllamaMessages(req),
        stream: true,
        keep_alive: this.keepAlive, // keep the routed model warm between turns
        options: this.options(req),
      }),
      signal: ctx?.signal,
    });
    if (!res.ok || !res.body) {
      this.lastHealthy = false;
      throw new ProviderNotReadyError(this.info.id, `stream failed: ${res.status}`);
    }
    this.lastHealthy = true;

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf("\n")) !== -1) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line) continue;
          const evt = JSON.parse(line) as {
            message?: { content?: string };
            done?: boolean;
            model?: string;
          };
          const delta = evt.message?.content ?? "";
          if (delta) yield { delta };
          if (evt.done) {
            yield { delta: "", done: true, model: evt.model ?? model };
            return;
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  private toOllamaMessages(req: ModelRequest): { role: string; content: string; images?: string[] }[] {
    return [
      ...(req.system ? [{ role: "system", content: req.system }] : []),
      ...req.messages.map((m) => ({
        role: m.role === "tool" ? "assistant" : m.role,
        content: m.content,
        // Multimodal: a vision model (llava, qwen2-vl, …) reads these; text-only
        // models ignore them.
        ...(m.images?.length ? { images: m.images } : {}),
      })),
    ];
  }

  private options(req: ModelRequest): Record<string, unknown> {
    const opts: Record<string, unknown> = {};
    if (req.temperature != null) opts.temperature = req.temperature;
    if (req.maxTokens != null) opts.num_predict = req.maxTokens;
    return opts;
  }
}
