import type { ModelMessage, ModelRequest } from "@sable/shared";
import type { MemorySystem } from "../memory/MemorySystem.js";
import { buildSystemPrompt } from "./persona.js";

/**
 * Assembles the model request for a turn: Sable's persona + everything it has
 * learned about the user (long-term memory) + the recent working-memory window.
 * This is the stage where a smaller local model is made to punch above its
 * weight — it walks into every turn already knowing who it's talking to.
 */
export class ContextManager {
  constructor(
    private readonly memory: MemorySystem,
    private readonly maxWorkingMessages: number,
    private readonly creator?: string,
    private readonly maxInjectedFacts = 40,
  ) {}

  async build(conversationId: string, traceId?: string): Promise<ModelRequest> {
    const [recent, memories, userName] = await Promise.all([
      this.memory.recent(conversationId, this.maxWorkingMessages),
      this.memory.listFacts(this.maxInjectedFacts),
      this.memory.getPref<string | undefined>("userName", undefined),
    ]);

    const system = buildSystemPrompt({ creator: this.creator, userName, memories });
    const messages: ModelMessage[] = recent.map((m) => ({
      role: m.role === "tool" ? "assistant" : m.role,
      content: m.content,
    }));

    return {
      system,
      messages: messages.length ? messages : [{ role: "user", content: "" }],
      metadata: { traceId, conversationId, injectedFacts: memories.length },
    };
  }
}
