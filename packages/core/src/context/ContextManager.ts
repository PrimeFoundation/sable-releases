import type { ModelMessage, ModelRequest } from "@sable/shared";
import type { MemorySystem } from "../memory/MemorySystem.js";

const SYSTEM_PROMPT =
  "You are Sable, a personal AI platform. Be precise, calm, and technical. " +
  "You operate inside a larger system with memory, tools, and agents.";

/**
 * Assembles the model request for a turn: system prompt + working-memory
 * window. This is where retrieval-augmented context (long-term memory, tool
 * results, user preferences) will be woven in as those systems mature.
 */
export class ContextManager {
  constructor(
    private readonly memory: MemorySystem,
    private readonly maxWorkingMessages: number,
  ) {}

  async build(conversationId: string, traceId?: string): Promise<ModelRequest> {
    const recent = await this.memory.recent(conversationId, this.maxWorkingMessages);
    const messages: ModelMessage[] = recent.map((m) => ({
      role: m.role === "tool" ? "assistant" : m.role,
      content: m.content,
    }));
    return {
      system: SYSTEM_PROMPT,
      messages: messages.length ? messages : [{ role: "user", content: "" }],
      metadata: { traceId, conversationId },
    };
  }
}
