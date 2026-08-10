import type {
  ModelProviderInfo,
  ModelRequest,
  ModelResponse,
  ModelResponseChunk,
  ProviderConfig,
  ProviderStatus,
} from "@sable/shared";
import { sleep } from "@sable/shared";
import type { ModelProvider, RequestContext } from "../ModelProvider.js";

/**
 * The default v0.1 intelligence: deterministic, believable, offline. It stands
 * in for a real model behind the exact same interface, so the day a real model
 * arrives, nothing above this line changes.
 */
export class MockProvider implements ModelProvider {
  readonly info: ModelProviderInfo = {
    id: "mock",
    label: "Demo / Mock",
    requiresApiKey: false,
    models: ["sable-demo-1"],
    demo: true,
  };

  private model = "sable-demo-1";
  private latency = 320;

  configure(config: ProviderConfig): void {
    if (config.model) this.model = config.model;
  }

  isReady(): boolean {
    return true;
  }

  status(): ProviderStatus {
    return "ready";
  }

  async complete(req: ModelRequest, ctx?: RequestContext): Promise<ModelResponse> {
    await sleep(this.latency);
    if (ctx?.signal?.aborted) throw new Error("aborted");
    const content = this.reply(req);
    return {
      content,
      provider: this.info.id,
      model: this.model,
      finishReason: "stop",
      usage: { promptTokens: this.estimateTokens(req), completionTokens: this.estimateTokens({ messages: [{ role: "assistant", content }] } as ModelRequest) },
    };
  }

  async *stream(req: ModelRequest, ctx?: RequestContext): AsyncIterable<ModelResponseChunk> {
    const full = this.reply(req);
    const tokens = full.split(/(\s+)/);
    for (const t of tokens) {
      if (ctx?.signal?.aborted) return;
      await sleep(18);
      yield { delta: t };
    }
    yield { delta: "", done: true };
  }

  /** Deterministic, intent-aware demo responses. Same input → same output. */
  private reply(req: ModelRequest): string {
    const last = [...req.messages].reverse().find((m) => m.role === "user");
    const text = (last?.content ?? "").trim();
    const lower = text.toLowerCase();

    if (!text) {
      return "Sable is online in demo mode. Ask me anything — I'll respond with mock intelligence until a real model provider is connected.";
    }
    if (/^(hi|hello|hey|yo|greetings)\b/.test(lower)) {
      return "Hello. I'm Sable, running in demo mode. My reasoning here is simulated, but the architecture around me — orchestrator, memory, tools, agents, event bus — is real and ready for a live model.";
    }
    if (lower.includes("who are you") || lower.includes("what are you")) {
      return "I'm Sable — a personal AI platform, not just a chat window. Right now you're talking to my MockProvider. When a real ModelProvider (OpenAI, Anthropic, or a local model) is configured, my responses become genuinely intelligent while everything else stays the same.";
    }
    if (lower.includes("status") || lower.includes("health") || lower.includes("system")) {
      return "Running a system check… Core: ONLINE. Model: DEMO/MOCK (ready). Memory: READY. Tools: registered and idle. Agents: General agent standing by. Open the System panel on the right for live telemetry.";
    }
    if (lower.includes("architecture") || lower.includes("how do you work")) {
      return "Your message flows through: Sable Core → Context Manager → Memory → the active ModelProvider → any Tool calls → back to the UI, with every step emitted on the event bus. In demo mode the ModelProvider is mocked; swapping in a real one requires no changes to this pipeline.";
    }
    if (lower.endsWith("?")) {
      return `That's a good question. In demo mode I answer deterministically, so here's a structured take:\n\n• What you asked: "${truncate(text, 120)}"\n• How I'd handle it live: route through the active agent, pull relevant memory, call any needed tools, then synthesize an answer.\n\nConnect a real model provider in Settings to get a substantive answer.`;
    }
    return `Received: "${truncate(text, 160)}".\n\nI've logged this turn, updated working memory, and produced this deterministic demo reply. With a live ModelProvider connected, this same pipeline yields a real, reasoned response.`;
  }

  private estimateTokens(req: ModelRequest): number {
    const chars = req.messages.reduce((n, m) => n + m.content.length, 0);
    return Math.ceil(chars / 4);
  }
}

function truncate(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n)}…` : s;
}
