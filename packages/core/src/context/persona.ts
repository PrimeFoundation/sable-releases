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
  userName?: string;
  /** Everything Sable has learned about the user, grouped by category. */
  memories: PersonaMemory[];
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
  if (ctx.userName) parts.push(`\nThe user's name is ${ctx.userName}. Use it naturally.`);
  if (ctx.memories.length > 0) {
    const byCategory = new Map<string, string[]>();
    for (const m of ctx.memories) {
      const key = CATEGORY_LABEL[m.category] ? m.category : "other";
      if (!byCategory.has(key)) byCategory.set(key, []);
      byCategory.get(key)!.push(m.text);
    }
    const sections = CATEGORY_ORDER.filter((c) => byCategory.has(c)).map((c) => {
      const items = byCategory.get(c)!.map((t) => `  - ${t}`).join("\n");
      return `${CATEGORY_LABEL[c]}:\n${items}`;
    });
    parts.push(
      `\nWhat you know about the user, from your long-term memory (treat as established unless the user corrects it):\n${sections.join("\n")}`,
    );
  }
  return parts.join("\n");
}
