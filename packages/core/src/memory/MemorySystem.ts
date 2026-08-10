import type { Conversation, Message } from "@sable/shared";
import { createId, deriveTitle, now } from "@sable/shared";
import type { StorageAdapter } from "../infrastructure/storage/StorageAdapter.js";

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

export interface MemoryEntry {
  id: string;
  text: string;
  category: MemoryCategory;
  createdAt: number;
}

export interface LongTermMemory {
  /** Key/value durable store (used internally and by tools). */
  remember(key: string, value: unknown): Promise<void>;
  recall(key: string): Promise<unknown>;
  /**
   * Record a durable memory. Sable NEVER forgets on its own — memory is
   * unbounded and permanent. Duplicates are skipped. Returns true if new.
   */
  addMemory(text: string, category?: MemoryCategory): Promise<boolean>;
  /** Recent memory texts (for context injection); omit limit for all. */
  listMemoryTexts(limit?: number): Promise<string[]>;
  /** Full memory entries, most recent first; omit limit for all. */
  listMemories(limit?: number): Promise<MemoryEntry[]>;
  memoryCount(): Promise<number>;
  /** User-driven correction only: remove one memory, or wipe all of them. */
  forgetMemory(text: string): Promise<boolean>;
  clearMemories(): Promise<void>;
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

/**
 * v0.1 memory implementation: a single StorageAdapter backing all four faces.
 * Simple on purpose. The interfaces above are the contract that survives when
 * this implementation is replaced.
 */
export class MemorySystem
  implements WorkingMemory, ConversationMemory, LongTermMemory, PreferenceStore
{
  constructor(private readonly storage: StorageAdapter) {}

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

  // --- LongTermMemory ---
  async remember(key: string, value: unknown): Promise<void> {
    await this.storage.set(ltmKey(key), value);
  }
  async recall(key: string): Promise<unknown> {
    return this.storage.get(ltmKey(key));
  }

  /**
   * Record a durable memory, skipping duplicates. There is deliberately NO cap
   * and NO trimming: Sable never forgets on its own. Returns true if new.
   */
  async addMemory(text: string, category: MemoryCategory = "fact"): Promise<boolean> {
    const clean = text.trim();
    if (!clean) return false;
    const entries = await this.entries();
    const norm = normalizeFact(clean);
    if (entries.some((e) => normalizeFact(e.text) === norm)) return false;
    entries.push({ id: createId("mem"), text: clean, category, createdAt: now() });
    await this.storage.set(FACTS_KEY, entries);
    return true;
  }

  /** Most-recent memory texts first; omit `limit` for the entire store. */
  async listMemoryTexts(limit?: number): Promise<string[]> {
    return (await this.listMemories(limit)).map((e) => e.text);
  }

  /** Most-recent memory entries first; omit `limit` for the entire store. */
  async listMemories(limit?: number): Promise<MemoryEntry[]> {
    const entries = await this.entries();
    const slice = limit != null ? entries.slice(-limit) : entries;
    return slice.slice().reverse();
  }

  async memoryCount(): Promise<number> {
    return (await this.entries()).length;
  }

  /** Remove any memory matching `text` (normalized). User-driven correction only. */
  async forgetMemory(text: string): Promise<boolean> {
    const norm = normalizeFact(text);
    const entries = await this.entries();
    const kept = entries.filter((e) => normalizeFact(e.text) !== norm);
    if (kept.length === entries.length) return false;
    await this.storage.set(FACTS_KEY, kept);
    return true;
  }

  async clearMemories(): Promise<void> {
    await this.storage.set(FACTS_KEY, []);
  }

  private async entries(): Promise<MemoryEntry[]> {
    const raw = (await this.storage.get<Partial<MemoryEntry>[]>(FACTS_KEY)) ?? [];
    // Migrate older entries that predate categories.
    return raw.map((e) => ({
      id: e.id ?? createId("mem"),
      text: e.text ?? "",
      category: e.category ?? "fact",
      createdAt: e.createdAt ?? now(),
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
