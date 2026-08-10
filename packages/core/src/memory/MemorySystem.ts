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

export interface LongTermMemory {
  /** Placeholder for durable, cross-conversation recall (vectors, facts). */
  remember(key: string, value: unknown): Promise<void>;
  recall(key: string): Promise<unknown>;
}

export interface PreferenceStore {
  getPref<T>(key: string, fallback: T): Promise<T>;
  setPref<T>(key: string, value: T): Promise<void>;
}

const CONV_INDEX = "conv:index";
const convKey = (id: string) => `conv:${id}`;
const msgKey = (id: string) => `msgs:${id}`;
const prefKey = (k: string) => `pref:${k}`;
const ltmKey = (k: string) => `ltm:${k}`;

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

  // --- LongTermMemory (placeholder) ---
  async remember(key: string, value: unknown): Promise<void> {
    await this.storage.set(ltmKey(key), value);
  }
  async recall(key: string): Promise<unknown> {
    return this.storage.get(ltmKey(key));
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
  async stats(): Promise<{ conversations: number; messages: number }> {
    const index = await this.index();
    let messages = 0;
    for (const id of index) messages += (await this.messages(id)).length;
    return { conversations: index.length, messages };
  }

  private async index(): Promise<string[]> {
    return (await this.storage.get<string[]>(CONV_INDEX)) ?? [];
  }
}
