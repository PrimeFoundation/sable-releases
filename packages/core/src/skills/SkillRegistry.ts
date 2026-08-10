import type { Skill } from "./Skill.js";
import { parseSkillMarkdown } from "./Skill.js";

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "of", "to", "for", "in", "on", "with", "my", "me",
  "you", "your", "is", "are", "this", "that", "it", "please", "help", "can", "i",
  "use", "using", "how", "do", "does", "make", "get", "want", "need",
]);

/**
 * Holds Sable's catalog of skills/personas and matches the relevant ones to a
 * request. Matching is a lightweight keyword overlap against each skill's
 * name + description — enough to pull in the right specialist behavior without
 * a model call. A model-based selector can replace `match` later.
 */
export class SkillRegistry {
  private readonly skills = new Map<string, Skill>();

  register(skill: Skill): void {
    this.skills.set(skill.name.toLowerCase(), skill);
  }

  /** Parse and register raw SKILL.md / agent.md documents. */
  load(sources: { raw: string; source?: string }[]): number {
    let n = 0;
    for (const s of sources) {
      const skill = parseSkillMarkdown(s.raw, s.source);
      if (skill) {
        this.register(skill);
        n++;
      }
    }
    return n;
  }

  get(name: string): Skill | undefined {
    return this.skills.get(name.toLowerCase());
  }

  list(): Skill[] {
    return [...this.skills.values()];
  }

  count(): number {
    return this.skills.size;
  }

  /** The most relevant skills for a request, highest score first. */
  match(text: string, limit = 2): Skill[] {
    const terms = tokenize(text);
    if (terms.size === 0) return [];
    const scored: { skill: Skill; score: number }[] = [];
    for (const skill of this.skills.values()) {
      const haystack = tokenize(`${skill.name} ${skill.description} ${skill.division ?? ""}`);
      let score = 0;
      for (const t of terms) if (haystack.has(t)) score++;
      if (score > 0) scored.push({ skill, score });
    }
    scored.sort((a, b) => b.score - a.score);
    // Require at least two overlapping terms to avoid spurious single-word hits.
    return scored.filter((s) => s.score >= 2).slice(0, limit).map((s) => s.skill);
  }
}

function tokenize(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOPWORDS.has(w))
      .map(stem),
  );
}

/** Very light suffix stripping so review/reviewing and refactor/refactoring match. */
function stem(w: string): string {
  if (w.length > 4 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith("ed")) return w.slice(0, -2);
  if (w.length > 4 && w.endsWith("ies")) return `${w.slice(0, -3)}y`;
  if (w.length > 4 && w.endsWith("es")) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s")) return w.slice(0, -1);
  return w;
}
