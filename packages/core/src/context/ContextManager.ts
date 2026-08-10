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
    // Creator is resolved at runtime from the identity store (established at the
    // first-run ceremony) — never a hard-coded string.
    private readonly creatorProvider?: () => string | undefined,
    // Memory storage is permanent (never forgotten); this only bounds how many
    // recent memories are injected per prompt. Semantic retrieval will replace
    // recency-windowing later so older memories resurface when relevant.
    private readonly maxInjectedFacts = 120,
  ) {}

  async build(conversationId: string, traceId?: string): Promise<ModelRequest> {
    const [recent, entries, userName] = await Promise.all([
      this.memory.recent(conversationId, this.maxWorkingMessages),
      this.memory.listMemories(this.maxInjectedFacts),
      this.memory.getPref<string | undefined>("userName", undefined),
    ]);

    const memories = entries.map((e) => ({ category: e.category, text: e.text }));
    const system = buildSystemPrompt({ creator: this.creatorProvider?.(), userName, memories });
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
