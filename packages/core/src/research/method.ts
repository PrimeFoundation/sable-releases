import type { SourceType } from "./KnowledgeVault.js";

/**
 * Research methodology (directive §16): different questions want different
 * evidence. Instead of one generic pipeline, Aeon classifies a question and
 * tunes how it researches it — which search terms to add and which kinds of
 * sources to prefer. This is the lightweight form of "specialized research
 * sub-agents": a method per domain, applied by the same runner.
 */
export type ResearchMethod = "academic" | "technical" | "news" | "general";

export interface MethodConfig {
  label: string;
  /** Extra terms appended to steer web search toward the right corpus. */
  querySuffix: string;
  /** Source types this method trusts most — candidates of these are read first. */
  preferredTypes: SourceType[];
}

/** Heuristic (model-free) classification from the question's wording. */
export function classifyMethod(question: string): ResearchMethod {
  const q = question.toLowerCase();
  if (/\b(study|studies|research|evidence|clinical|trial|peer.?review|meta.?analysis|hypothesis|theorem|proof|journal)\b/.test(q))
    return "academic";
  if (/\b(code|api|library|framework|implement|implementation|function|documentation|docs|compile|syntax|algorithm|sdk|programming|config)\b/.test(q))
    return "technical";
  if (/\b(latest|recent|current|today|this year|2024|2025|2026|news|breaking|update|announced|release|now)\b/.test(q))
    return "news";
  return "general";
}

export function methodConfig(method: ResearchMethod): MethodConfig {
  switch (method) {
    case "academic":
      return { label: "academic", querySuffix: "research study evidence", preferredTypes: ["peer_reviewed", "primary", "official_docs", "government"] };
    case "technical":
      return { label: "technical", querySuffix: "documentation reference", preferredTypes: ["official_docs", "standard", "community"] };
    case "news":
      return { label: "current events", querySuffix: "latest news", preferredTypes: ["journalism", "government"] };
    default:
      return { label: "general", querySuffix: "", preferredTypes: [] };
  }
}

/** Order candidate URLs so method-preferred source types are read first. */
export function preferSources<T extends { url: string }>(
  candidates: T[],
  preferredTypes: SourceType[],
  classify: (url: string) => SourceType,
): T[] {
  if (preferredTypes.length === 0) return candidates;
  const pref = new Set(preferredTypes);
  // Stable sort: preferred types float up, original order kept within each bucket.
  return candidates
    .map((c, i) => ({ c, i, p: pref.has(classify(c.url)) ? 0 : 1 }))
    .sort((a, b) => a.p - b.p || a.i - b.i)
    .map((x) => x.c);
}
