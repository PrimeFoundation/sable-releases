/**
 * A Skill is a reusable, data-driven capability definition: YAML frontmatter
 * (name, description, …) plus a markdown body of instructions. This is the same
 * format used by Anthropic Agent Skills and by community catalogs like
 * karpathy-skills and agency-agents — so Sable can ingest any of them.
 *
 * A Skill's instructions are injected into an agent's system prompt when the
 * skill is relevant to (or explicitly selected for) a task. Skills are how
 * Sable's one intelligence gains many specialized behaviors without new code.
 */
export interface Skill {
  name: string;
  description: string;
  instructions: string;
  /** Optional catalog metadata. */
  division?: string;
  emoji?: string;
  color?: string;
  source?: string;
}

/**
 * Parse a SKILL.md / agent.md style document (frontmatter + body). Tolerant of
 * the small YAML subset these files use (flat `key: value` pairs). Returns null
 * if there's no usable name.
 */
export function parseSkillMarkdown(raw: string, source?: string): Skill | null {
  const text = raw.replace(/^﻿/, "").replace(/\r\n/g, "\n");
  const fm = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const meta: Record<string, string> = {};
  let body = text;
  if (fm) {
    body = fm[2] ?? "";
    for (const line of (fm[1] ?? "").split("\n")) {
      const m = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
      if (!m) continue;
      meta[m[1]!.toLowerCase()] = stripQuotes(m[2]!.trim());
    }
  }

  const name = meta.name?.trim();
  if (!name) return null;

  return {
    name,
    description: meta.description?.trim() ?? "",
    instructions: body.trim(),
    division: meta.division || meta.category || undefined,
    emoji: meta.emoji || undefined,
    color: meta.color || undefined,
    source,
  };
}

function stripQuotes(s: string): string {
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}
