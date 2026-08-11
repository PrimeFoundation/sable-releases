import type { Conversation, Message } from "@sable/shared";
import type { MemoryEntry } from "../memory/MemorySystem.js";

/**
 * Data export — the owner can take their data out, plainly and completely. This
 * is a first-class right in a product built around ownership and privacy, not an
 * afterthought. Pure formatting; the host handles the actual file write.
 */

function fmtTime(t: number): string {
  return new Date(t).toISOString();
}

/** One conversation as readable Markdown. */
export function conversationToMarkdown(conversation: Conversation, messages: Message[]): string {
  const lines = [`# ${conversation.title}`, "", `_${messages.length} messages · exported ${fmtTime(Date.now())}_`, ""];
  for (const m of messages) {
    const who = m.role === "user" ? "You" : m.role === "assistant" ? "Sable" : m.role;
    lines.push(`**${who}**`, "", m.content.trim(), "");
  }
  return lines.join("\n");
}

export interface DataExport {
  exportedAt: string;
  version: 1;
  conversations: Array<{ conversation: Conversation; messages: Message[] }>;
  memories: MemoryEntry[];
}

/** A complete, portable snapshot of the owner's data (secrets excluded). */
export function buildDataExport(
  conversations: Array<{ conversation: Conversation; messages: Message[] }>,
  memories: MemoryEntry[],
): DataExport {
  return { exportedAt: fmtTime(Date.now()), version: 1, conversations, memories };
}
