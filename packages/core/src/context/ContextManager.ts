import type { ModelMessage, ModelRequest } from "@sable/shared";
import type { MemorySystem } from "../memory/MemorySystem.js";
import { OWNER_PROFILE_ID } from "../profiles/ProfileManager.js";
import { buildSystemPrompt } from "./persona.js";
import { fitToBudget } from "./budget.js";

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
    private readonly publicBioProvider?: () => string | undefined,
    /** Per-conversation "new topic" boundary — the id of the last message that existed
     *  when the owner said "new topic". Everything up to and including it is dropped from
     *  working context (a hard reset, so a former thread is forgotten). Id, not timestamp,
     *  so instant same-millisecond turns can't blur the boundary. */
    private readonly topicBoundaryProvider?: (conversationId: string) => string | undefined,
    private readonly maxInjectedFacts = 120,
    /** Token budget for injected memory (the most relevant that fit are kept). */
    private readonly maxMemoryTokens = 2000,
  ) {}

  async build(conversationId: string, traceId?: string): Promise<ModelRequest> {
    const active = this.activeProfileProvider?.() ?? {
      id: OWNER_PROFILE_ID,
      displayName: this.creatorProvider?.() ?? "the owner",
      isOwner: true,
    };

    let recent = await this.memory.recent(conversationId, this.maxWorkingMessages);
    // "New topic": drop everything up to and including the boundary message so the former
    // thread (and any stale aside, like a blocked-research mention) can't resurface. If the
    // boundary has already scrolled out of the window, every message here is post-boundary,
    // so keeping them all is correct.
    const boundaryId = this.topicBoundaryProvider?.(conversationId);
    if (boundaryId) {
      const idx = recent.findIndex((m) => m.id === boundaryId);
      if (idx >= 0) recent = recent.slice(idx + 1);
    }
    // Retrieve the memories most RELEVANT to the current turn (semantic when an
    // embedder is available, else confidence-ranked) rather than blindly recent.
    const lastUser = [...recent].reverse().find((m) => m.role === "user")?.content ?? "";
    const ranked = await this.memory.searchMemories(lastUser, {
      profileId: active.id,
      limit: this.maxInjectedFacts,
    });
    // Keep the most-relevant memories that fit the token budget — no overflow,
    // no wasted window, regardless of how much has been learned.
    const ownEntries = fitToBudget(ranked, this.maxMemoryTokens, (e) => e.text);

    const system = buildSystemPrompt({
      creator: this.creatorProvider?.(),
      activeUser: { name: active.displayName, isOwner: active.isOwner },
      ownerName: this.creatorProvider?.(),
      memories: ownEntries.map((e) => ({ category: e.category, text: e.text })),
      ownerPublicBio: this.publicBioProvider?.(),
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
