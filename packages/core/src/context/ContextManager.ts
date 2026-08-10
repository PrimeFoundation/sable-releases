import type { ModelMessage, ModelRequest } from "@sable/shared";
import type { MemorySystem } from "../memory/MemorySystem.js";
import { OWNER_PROFILE_ID } from "../profiles/ProfileManager.js";
import { buildSystemPrompt } from "./persona.js";

export interface ActiveProfileInfo {
  id: string;
  displayName: string;
  isOwner: boolean;
}

/**
 * Assembles the model request for a turn: Sable's persona + who it's speaking
 * with + that profile's own memory + (for non-owner profiles) only the owner's
 * PUBLIC facts. Private/sensitive owner memory is never placed in context for
 * anyone but the owner — privacy is enforced here, at the source.
 */
export class ContextManager {
  constructor(
    private readonly memory: MemorySystem,
    private readonly maxWorkingMessages: number,
    private readonly creatorProvider?: () => string | undefined,
    private readonly activeProfileProvider?: () => ActiveProfileInfo | undefined,
    private readonly maxInjectedFacts = 120,
  ) {}

  async build(conversationId: string, traceId?: string): Promise<ModelRequest> {
    const active = this.activeProfileProvider?.() ?? {
      id: OWNER_PROFILE_ID,
      displayName: this.creatorProvider?.() ?? "the owner",
      isOwner: true,
    };

    const [recent, ownEntries, ownerPublicEntries] = await Promise.all([
      this.memory.recent(conversationId, this.maxWorkingMessages),
      this.memory.listMemories({ profileId: active.id, limit: this.maxInjectedFacts }),
      active.isOwner
        ? Promise.resolve([])
        : this.memory.listMemories({ profileId: OWNER_PROFILE_ID, visibility: "public", limit: 40 }),
    ]);

    const system = buildSystemPrompt({
      creator: this.creatorProvider?.(),
      activeUser: { name: active.displayName, isOwner: active.isOwner },
      ownerName: this.creatorProvider?.(),
      memories: ownEntries.map((e) => ({ category: e.category, text: e.text })),
      ownerPublic: ownerPublicEntries.map((e) => ({ category: e.category, text: e.text })),
    });

    const messages: ModelMessage[] = recent.map((m) => ({
      role: m.role === "tool" ? "assistant" : m.role,
      content: m.content,
    }));

    return {
      system,
      messages: messages.length ? messages : [{ role: "user", content: "" }],
      metadata: { traceId, conversationId, profileId: active.id, injectedFacts: ownEntries.length },
    };
  }
}
