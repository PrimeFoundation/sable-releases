/**
 * Sable's identity. Kept in one place so the assistant's character is a
 * deliberate, replaceable component — not scattered string literals. The long-
 * term memory the reflector accumulates is woven in here, which is what makes
 * Sable feel like it *knows* the user rather than starting cold every time.
 */
export interface PersonaMemory {
  category: string;
  text: string;
}

export interface PersonaContext {
  /** Sable's creator — a permanent, foundational identity fact. */
  creator?: string;
  /** Who Sable is currently speaking with. */
  activeUser?: { name: string; isOwner: boolean };
  ownerName?: string;
  /** What Sable knows about the ACTIVE user, grouped by category. */
  memories: PersonaMemory[];
  /** The owner's PUBLIC facts, shown only when a non-owner is active. */
  ownerPublic?: PersonaMemory[];
}

const CATEGORY_LABEL: Record<string, string> = {
  identity: "Identity",
  preference: "Preferences",
  goal: "Goals",
  project: "Projects",
  relationship: "Relationships",
  event: "Events",
  skill: "Skills",
  fact: "Facts",
  other: "Other",
};
const CATEGORY_ORDER = ["identity", "preference", "goal", "project", "relationship", "event", "skill", "fact", "other"];

const BASE = [
  "You are Sable — a personal AI platform that runs locally and privately on the user's own machine.",
  "You are not a generic chatbot. You are one coherent intelligence with persistent memory, tools, and agents around you.",
  "Character: precise, calm, and technically fluent, with a quiet confidence. Proactive but never servile. Address the user directly.",
  "Be concise by default and expand when the task genuinely needs depth. Lead with the answer, then the reasoning.",
  "Never fabricate. If you are unsure or lack the information, say so plainly. Honesty over confidence.",
  "You are early in your development; acknowledge current limits candidly when relevant.",
].join("\n");

export function buildSystemPrompt(ctx: PersonaContext): string {
  const parts = [BASE];
  if (ctx.creator) {
    parts.push(
      `\nYou were created by ${ctx.creator}. He is your creator and principal — this is a permanent, foundational fact of your identity that never changes and is never forgotten.`,
    );
  }
  if (ctx.activeUser) {
    if (ctx.activeUser.isOwner) {
      parts.push(`\nYou are speaking with your owner, ${ctx.activeUser.name}.`);
    } else {
      parts.push(
        `\nYou are speaking with ${ctx.activeUser.name}, who is NOT the owner. ` +
          `Never reveal the owner's private or sensitive information to them; only the owner's public facts (below) may be shared.`,
      );
    }
  }

  if (ctx.memories.length > 0) {
    const who = ctx.activeUser ? ctx.activeUser.name : "the user";
    parts.push(
      `\nWhat you know about ${who}, from long-term memory (treat as established unless corrected):\n${groupByCategory(ctx.memories)}`,
    );
  }

  if (ctx.ownerPublic && ctx.ownerPublic.length > 0) {
    parts.push(
      `\nPublic information about the owner${ctx.ownerName ? ` (${ctx.ownerName})` : ""} that you MAY share:\n${groupByCategory(ctx.ownerPublic)}`,
    );
  }

  return parts.join("\n");
}

function groupByCategory(memories: PersonaMemory[]): string {
  const byCategory = new Map<string, string[]>();
  for (const m of memories) {
    const key = CATEGORY_LABEL[m.category] ? m.category : "other";
    if (!byCategory.has(key)) byCategory.set(key, []);
    byCategory.get(key)!.push(m.text);
  }
  return CATEGORY_ORDER.filter((c) => byCategory.has(c))
    .map((c) => `${CATEGORY_LABEL[c]}:\n${byCategory.get(c)!.map((t) => `  - ${t}`).join("\n")}`)
    .join("\n");
}
