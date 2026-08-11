import type { Conversation, Message } from "@sable/shared";
import { createId, deriveTitle, now } from "@sable/shared";
import type { StorageAdapter } from "../infrastructure/storage/StorageAdapter.js";
import { OWNER_PROFILE_ID, type Visibility } from "../profiles/ProfileManager.js";
import { cosineSimilarity, type EmbeddingProvider } from "../embeddings/EmbeddingProvider.js";

export type { Visibility } from "../profiles/ProfileManager.js";

/**
 * Four memory faces are defined as interfaces so their implementations can
 * evolve independently (working buffer today, vector store tomorrow) without
 * changing Sable Core, which depends only on these shapes.
 */

export interface WorkingMemory {
  /** The recent, in-context window for a conversation. */
  recent(conversationId: string, limit: number): Promise<Message[]>;
}

export interface ConversationMemory {
  create(title?: string): Promise<Conversation>;
  list(): Promise<Conversation[]>;
  get(id: string): Promise<Conversation | undefined>;
  rename(id: string, title: string): Promise<void>;
  delete(id: string): Promise<void>;
  append(message: Message): Promise<void>;
  messages(id: string): Promise<Message[]>;
}

/** The categories learned memory is organized into. Extend freely over time. */
export type MemoryCategory =
  | "identity"
  | "preference"
  | "goal"
  | "project"
  | "relationship"
  | "event"
  | "skill"
  | "fact"
  | "other";

export const MEMORY_CATEGORIES: MemoryCategory[] = [
  "identity",
  "preference",
  "goal",
  "project",
  "relationship",
  "event",
  "skill",
  "fact",
  "other",
];

/** Where a memory came from — its provenance. */
export type MemorySource = "reflection" | "admin" | "conversation" | "import" | "unknown";

export interface MemoryEntry {
  id: string;
  text: string;
  category: MemoryCategory;
  /** How widely this memory may be shared across profiles. */
  visibility: Visibility;
  /** Which profile this memory belongs to / is about. */
  profileId: string;
  createdAt: number;
  /** How this memory was learned. */
  source: MemorySource;
  /** Optional pointer to the origin (e.g. a conversation id). */
  sourceRef?: string;
  /** Last time this fact was observed/reinforced. */
  lastSeenAt: number;
  /** How many times observed — repeated facts strengthen (confidence signal). */
  strength: number;
  /** True when a later, contradicting fact replaced this one (kept as history). */
  superseded?: boolean;
  /** The id of the older fact this one replaced (its contradiction). */
  supersedes?: string;
}

export interface AddMemoryOptions {
  category?: MemoryCategory;
  visibility?: Visibility;
  profileId?: string;
  source?: MemorySource;
  sourceRef?: string;
}

export interface MemoryQuery {
  profileId?: string;
  visibility?: Visibility;
  limit?: number;
}

export interface LongTermMemory {
  /** Key/value durable store (used internally and by tools). */
  remember(key: string, value: unknown): Promise<void>;
  recall(key: string): Promise<unknown>;
  /**
   * Record a durable memory, scoped to a profile with a visibility. Sable NEVER
   * forgets on its own — memory is unbounded and permanent. Duplicates within a
   * profile are skipped. Returns true if new.
   */
  addMemory(text: string, opts?: AddMemoryOptions): Promise<boolean>;
  /** Recent memory texts (for context injection). */
  listMemoryTexts(query?: MemoryQuery): Promise<string[]>;
  /** Full memory entries, most recent first. */
  listMemories(query?: MemoryQuery): Promise<MemoryEntry[]>;
  memoryCount(query?: MemoryQuery): Promise<number>;
  /** Owner-driven correction only. Scope to a profile when given. */
  forgetMemory(text: string, profileId?: string): Promise<boolean>;
  clearMemories(profileId?: string): Promise<void>;
}

export interface PreferenceStore {
  getPref<T>(key: string, fallback: T): Promise<T>;
  setPref<T>(key: string, value: T): Promise<void>;
}

const CONV_INDEX = "conv:index";
const FACTS_KEY = "ltm:facts";
const convKey = (id: string) => `conv:${id}`;
const msgKey = (id: string) => `msgs:${id}`;
const prefKey = (k: string) => `pref:${k}`;
const ltmKey = (k: string) => `ltm:${k}`;

const normalizeFact = (s: string): string => s.trim().replace(/\s+/g, " ").toLowerCase();

export interface ConversationHit {
  conversationId: string;
  title: string;
  snippet: string;
  matchedAt: number;
}

/** A short excerpt centered on the first occurrence of `q` in `text`. */
function excerptAround(text: string, q: string, pad = 50): string {
  const i = text.toLowerCase().indexOf(q);
  if (i < 0) return text.slice(0, pad * 2);
  const start = Math.max(0, i - pad);
  const end = Math.min(text.length, i + q.length + pad);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
}

const tokenSet = (s: string): Set<string> =>
  new Set(normalizeFact(s).split(/[^a-z0-9]+/).filter(Boolean));

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

/** Word-boundary phrase containment (so "…1" does not match inside "…10"). */
function containsPhrase(hay: string, needle: string): boolean {
  if (needle.length < 6) return false;
  const i = hay.indexOf(needle);
  if (i < 0) return false;
  const boundary = (c: string) => c === "" || /[^a-z0-9]/.test(c);
  const before = i === 0 ? "" : hay[i - 1]!;
  const after = i + needle.length >= hay.length ? "" : hay[i + needle.length]!;
  return boundary(before) && boundary(after);
}

/**
 * Conservative near-duplicate test: two facts are redundant when identical, when
 * one word-bounded contains the other, or when their token overlap is very high.
 * Deliberately strict — merging distinct facts is worse than keeping a near-dup.
 * (True semantic dedup arrives with embeddings; this is the no-model first pass.)
 */
function isRedundant(aNorm: string, bNorm: string): boolean {
  if (aNorm === bNorm) return true;
  if (containsPhrase(aNorm, bNorm) || containsPhrase(bNorm, aNorm)) return true;
  return jaccard(tokenSet(aNorm), tokenSet(bNorm)) >= 0.82;
}

// --- Contradiction detection (polarity-based; a model handles value-changes) ---
const NEG_MARKER =
  /\b(not|never|none|isn't|aren't|wasn't|weren't|doesn't|don't|didn't|won't|can't|cannot|dislikes?|hates?|stopped|quit)\b|n't|no longer|no more/;
const isNegative = (s: string): boolean => NEG_MARKER.test(normalizeFact(s));

// Words that carry no subject meaning (so the SUBJECT/OBJECT nouns can be
// compared). Sentiment/negation verbs are dropped here — polarity is judged
// separately — so "likes coffee" and "hates coffee" both reduce to {coffee}.
const CONTENT_STOP = new Set(
  ("the a an is are was were be been being to of and or that this it its he she they them i you we my " +
    "your our not no never none does do did will would can could cannot has have had for in on at with as " +
    "but so if then a an about into over under again more most very just really also any some " +
    "like likes liked love loves loved enjoy enjoys prefer prefers want wants hate hates dislike dislikes " +
    "stopped quit longer anymore").split(/\s+/),
);
const contentTokens = (s: string): Set<string> =>
  new Set([...tokenSet(s)].filter((t) => !CONTENT_STOP.has(t)));

/**
 * Two facts contradict when they concern the same subject/object but with
 * opposite polarity — e.g. "likes coffee" vs "no longer likes coffee". The newer
 * one supersedes the older belief. (Same-polarity value changes — "lives in NYC"
 * → "lives in LA" — need semantic understanding and are deferred to the model.)
 */
function contradicts(a: string, b: string): boolean {
  if (isNegative(a) === isNegative(b)) return false;
  const ca = contentTokens(a);
  const cb = contentTokens(b);
  if (ca.size === 0 || cb.size === 0) return false;
  return jaccard(ca, cb) >= 0.6;
}

/**
 * v0.1 memory implementation: a single StorageAdapter backing all four faces.
 * Simple on purpose. The interfaces above are the contract that survives when
 * this implementation is replaced.
 */
export class MemorySystem
  implements WorkingMemory, ConversationMemory, LongTermMemory, PreferenceStore
{
  constructor(private readonly storage: StorageAdapter) {}

  // --- Semantic recall (optional; falls back to confidence ranking) ---
  private embedder?: EmbeddingProvider;
  private readonly vecCache = new Map<string, { text: string; vector: number[]; embedderId: string }>();

  /** Enable semantic recall with an embedder, or clear it (pass undefined). */
  setEmbedder(embedder?: EmbeddingProvider): void {
    this.embedder = embedder;
    this.vecCache.clear();
  }

  /**
   * The memories most RELEVANT to a query — by meaning when an embedder is
   * available (semantic), otherwise by confidence (reinforcement + recency).
   * This is what context injection should use so Sable recalls what matters to
   * the current turn, not just what's recent. Never throws: any embedder failure
   * (e.g. the embed model isn't pulled) falls back to confidence ranking.
   */
  async searchMemories(query: string, opts?: { profileId?: string; limit?: number }): Promise<MemoryEntry[]> {
    const entries = await this.listMemories({ profileId: opts?.profileId });
    const limit = opts?.limit ?? entries.length;
    const q = query.trim();
    if (!this.embedder || !q || entries.length <= limit) {
      return this.byConfidence(entries).slice(0, limit);
    }
    try {
      const vectors = await this.embedVectors(entries);
      const [qv] = await this.embedder.embed([q]);
      if (!qv) return this.byConfidence(entries).slice(0, limit);
      const nowTs = now();
      // Blend meaning (dominant) with confidence so a strongly-held, on-topic
      // fact beats an off-topic one, and ties break toward well-established facts.
      const scored = entries.map((e, i) => ({
        e,
        s: 0.7 * cosineSimilarity(qv, vectors[i]!) + 0.3 * this.confidence(e, nowTs),
      }));
      scored.sort((a, b) => b.s - a.s);
      return scored.slice(0, limit).map((x) => x.e);
    } catch {
      return this.byConfidence(entries).slice(0, limit);
    }
  }

  private byConfidence(entries: MemoryEntry[]): MemoryEntry[] {
    const nowTs = now();
    return entries.slice().sort((a, b) => this.confidence(b, nowTs) - this.confidence(a, nowTs));
  }

  /** Embed only new/changed memories; reuse cached vectors for the rest. */
  private async embedVectors(entries: MemoryEntry[]): Promise<number[][]> {
    const embedder = this.embedder!;
    const need = entries.filter((e) => {
      const c = this.vecCache.get(e.id);
      return !c || c.text !== e.text || c.embedderId !== embedder.id;
    });
    if (need.length > 0) {
      const vs = await embedder.embed(need.map((e) => e.text));
      need.forEach((e, i) => {
        const v = vs[i];
        if (v) this.vecCache.set(e.id, { text: e.text, vector: v, embedderId: embedder.id });
      });
    }
    return entries.map((e) => this.vecCache.get(e.id)?.vector ?? []);
  }

  // --- ConversationMemory ---
  async create(title?: string): Promise<Conversation> {
    const conv: Conversation = {
      id: createId("conv"),
      title: title ?? "New Conversation",
      createdAt: now(),
      updatedAt: now(),
      messageCount: 0,
    };
    await this.storage.set(convKey(conv.id), conv);
    await this.storage.set(msgKey(conv.id), []);
    const index = await this.index();
    index.unshift(conv.id);
    await this.storage.set(CONV_INDEX, index);
    return conv;
  }

  async list(): Promise<Conversation[]> {
    const index = await this.index();
    const convs: Conversation[] = [];
    for (const id of index) {
      const c = await this.storage.get<Conversation>(convKey(id));
      if (c) convs.push(c);
    }
    return convs;
  }

  async get(id: string): Promise<Conversation | undefined> {
    return this.storage.get<Conversation>(convKey(id));
  }

  async rename(id: string, title: string): Promise<void> {
    const conv = await this.get(id);
    if (!conv) return;
    conv.title = title;
    conv.updatedAt = now();
    await this.storage.set(convKey(id), conv);
  }

  async delete(id: string): Promise<void> {
    await this.storage.delete(convKey(id));
    await this.storage.delete(msgKey(id));
    const index = (await this.index()).filter((x) => x !== id);
    await this.storage.set(CONV_INDEX, index);
  }

  async append(message: Message): Promise<void> {
    const msgs = await this.messages(message.conversationId);
    msgs.push(message);
    await this.storage.set(msgKey(message.conversationId), msgs);
    const conv = await this.get(message.conversationId);
    if (conv) {
      conv.messageCount = msgs.length;
      conv.updatedAt = now();
      if (conv.messageCount === 1 && message.role === "user") {
        conv.title = deriveTitle(message.content);
      }
      await this.storage.set(convKey(conv.id), conv);
    }
  }

  async messages(id: string): Promise<Message[]> {
    return (await this.storage.get<Message[]>(msgKey(id))) ?? [];
  }

  // --- WorkingMemory ---
  async recent(conversationId: string, limit: number): Promise<Message[]> {
    const all = await this.messages(conversationId);
    return all.slice(-limit);
  }

  /**
   * Search across all conversations by message content. Returns one hit per
   * matching conversation (most recent match), with a snippet around the match —
   * so the owner can find that thing they discussed weeks ago.
   */
  async searchConversations(query: string, limit = 20): Promise<ConversationHit[]> {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const hits: ConversationHit[] = [];
    for (const conv of await this.list()) {
      const msgs = await this.messages(conv.id);
      // Prefer the most recent matching message in each conversation.
      const match = [...msgs].reverse().find((m) => m.content.toLowerCase().includes(q));
      if (match) {
        hits.push({
          conversationId: conv.id,
          title: conv.title,
          snippet: excerptAround(match.content, q),
          matchedAt: match.createdAt,
        });
      }
    }
    hits.sort((a, b) => b.matchedAt - a.matchedAt);
    return hits.slice(0, limit);
  }

  // --- LongTermMemory ---
  async remember(key: string, value: unknown): Promise<void> {
    await this.storage.set(ltmKey(key), value);
  }
  async recall(key: string): Promise<unknown> {
    return this.storage.get(ltmKey(key));
  }

  /**
   * Record a durable memory, skipping duplicates within the same profile. No cap
   * and no trimming: Sable never forgets on its own. Returns true if new.
   */
  async addMemory(text: string, opts: AddMemoryOptions = {}): Promise<boolean> {
    const clean = text.trim();
    if (!clean) return false;
    const profileId = opts.profileId ?? OWNER_PROFILE_ID;
    const entries = await this.entries();
    const norm = normalizeFact(clean);

    // Reinforce an existing near-duplicate instead of adding a redundant fact:
    // repeated observation strengthens the memory (confidence) rather than
    // cluttering it. Keep the more informative (longer) phrasing.
    const match = entries.find(
      (e) => e.profileId === profileId && !e.superseded && isRedundant(normalizeFact(e.text), norm),
    );
    if (match) {
      match.strength += 1;
      match.lastSeenAt = now();
      if (clean.length > match.text.length) match.text = clean;
      if (opts.sourceRef) match.sourceRef = opts.sourceRef;
      await this.storage.set(FACTS_KEY, entries);
      return false;
    }

    const ts = now();

    // Contradiction: a new fact with opposite polarity on the same subject
    // supersedes the older belief (kept as history, excluded from active recall).
    const conflict = entries.find(
      (e) => e.profileId === profileId && !e.superseded && contradicts(e.text, clean),
    );
    if (conflict) {
      conflict.superseded = true;
      entries.push({
        id: createId("mem"),
        text: clean,
        category: opts.category ?? conflict.category,
        visibility: opts.visibility ?? "private",
        profileId,
        createdAt: ts,
        source: opts.source ?? "unknown",
        sourceRef: opts.sourceRef,
        lastSeenAt: ts,
        strength: 1,
        supersedes: conflict.id,
      });
      await this.storage.set(FACTS_KEY, entries);
      return true;
    }
    entries.push({
      id: createId("mem"),
      text: clean,
      category: opts.category ?? "fact",
      visibility: opts.visibility ?? "private",
      profileId,
      createdAt: ts,
      source: opts.source ?? "unknown",
      sourceRef: opts.sourceRef,
      lastSeenAt: ts,
      strength: 1,
    });
    await this.storage.set(FACTS_KEY, entries);
    return true;
  }

  /**
   * Memory texts for CONTEXT INJECTION, ranked by confidence — a blend of
   * reinforcement strength and recency — so that when only a few memories fit,
   * the most-established and most-relevant ones win over blind recency.
   */
  async listMemoryTexts(query?: MemoryQuery): Promise<string[]> {
    const all = await this.listMemories({ ...query, limit: undefined });
    const nowTs = now();
    const ranked = all.slice().sort((a, b) => this.confidence(b, nowTs) - this.confidence(a, nowTs));
    const limited = query?.limit != null ? ranked.slice(0, query.limit) : ranked;
    return limited.map((e) => e.text);
  }

  /**
   * Confidence for recall: reinforcement (saturating) + recency decay. The decay
   * is category-aware — EPISODIC memory (a specific "event": "went to the gym
   * yesterday") fades quickly, while SEMANTIC facts (identity, preferences,
   * skills) persist. So a durable fact outranks a stale event over time, the way
   * human memory works.
   */
  private confidence(e: MemoryEntry, nowTs: number): number {
    const ageDays = Math.max(0, (nowTs - e.lastSeenAt) / 86_400_000);
    const halfLife = e.category === "event" ? 7 : 90; // episodic vs semantic
    const recency = 1 / (1 + ageDays / halfLife);
    const strength = Math.min(e.strength, 5) / 5; // saturate at 5 observations
    return strength * 0.6 + recency * 0.4;
  }

  /** Most-recent memory entries first, filtered by profile/visibility. */
  async listMemories(query?: MemoryQuery): Promise<MemoryEntry[]> {
    let entries = await this.entries();
    // Superseded (contradicted) beliefs are history, not current knowledge.
    entries = entries.filter((e) => !e.superseded);
    if (query?.profileId) entries = entries.filter((e) => e.profileId === query.profileId);
    if (query?.visibility) entries = entries.filter((e) => e.visibility === query.visibility);
    const reversed = entries.slice().reverse();
    return query?.limit != null ? reversed.slice(0, query.limit) : reversed;
  }

  async memoryCount(query?: MemoryQuery): Promise<number> {
    return (await this.listMemories(query)).length;
  }

  /** Remove any memory matching `text` (optionally within one profile). */
  async forgetMemory(text: string, profileId?: string): Promise<boolean> {
    const norm = normalizeFact(text);
    const entries = await this.entries();
    const kept = entries.filter(
      (e) => !(normalizeFact(e.text) === norm && (!profileId || e.profileId === profileId)),
    );
    if (kept.length === entries.length) return false;
    await this.storage.set(FACTS_KEY, kept);
    return true;
  }

  async clearMemories(profileId?: string): Promise<void> {
    if (!profileId) {
      await this.storage.set(FACTS_KEY, []);
      return;
    }
    const kept = (await this.entries()).filter((e) => e.profileId !== profileId);
    await this.storage.set(FACTS_KEY, kept);
  }

  private async entries(): Promise<MemoryEntry[]> {
    const raw = (await this.storage.get<Partial<MemoryEntry>[]>(FACTS_KEY)) ?? [];
    // Migrate older entries: pre-profile memories belong to the Owner and are
    // private by default (never leaked to other profiles until reclassified).
    return raw.map((e) => ({
      id: e.id ?? createId("mem"),
      text: e.text ?? "",
      category: e.category ?? "fact",
      visibility: e.visibility ?? "private",
      profileId: e.profileId ?? OWNER_PROFILE_ID,
      createdAt: e.createdAt ?? now(),
      source: e.source ?? "unknown",
      sourceRef: e.sourceRef,
      lastSeenAt: e.lastSeenAt ?? e.createdAt ?? now(),
      strength: e.strength ?? 1,
      superseded: e.superseded,
      supersedes: e.supersedes,
    }));
  }

  // --- PreferenceStore ---
  async getPref<T>(key: string, fallback: T): Promise<T> {
    const v = await this.storage.get<T>(prefKey(key));
    return v === undefined ? fallback : v;
  }
  async setPref<T>(key: string, value: T): Promise<void> {
    await this.storage.set(prefKey(key), value);
  }

  // --- stats for telemetry ---
  async stats(): Promise<{ conversations: number; messages: number; facts: number }> {
    const index = await this.index();
    let messages = 0;
    for (const id of index) messages += (await this.messages(id)).length;
    return { conversations: index.length, messages, facts: await this.memoryCount() };
  }

  private async index(): Promise<string[]> {
    return (await this.storage.get<string[]>(CONV_INDEX)) ?? [];
  }
}
