import { createId, now } from "@sable/shared";
import type { EventBus } from "../events/EventBus.js";
import type { KnowledgeVault, Source, SourceType } from "./KnowledgeVault.js";
import type { ResearchMission } from "./Mission.js";
import type { ResearchReport } from "./ResearchReport.js";
import { classifyMethod, methodConfig, preferSources } from "./method.js";

/** Web access for research — a thin projection of the app's NetProvider. */
export interface ResearchNet {
  webSearch(query: string): Promise<{ title: string; url: string }[]>;
  fetchUrl(url: string): Promise<{ ok: boolean; title?: string; text?: string }>;
}

/** Synthesis over gathered sources — wired to the active model provider. */
export interface ResearchModel {
  synthesize(prompt: string): Promise<string>;
}

// A single model call that hasn't returned in this long is treated as stuck — it
// REJECTS so the caller's graceful fallback runs, instead of hanging the whole
// mission (and, via the scheduler, all autonomous research).
const MODEL_TIMEOUT_MS = 90_000;

/** Race a promise against a timeout; rejects if it doesn't settle in time. */
function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([p, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  }) as Promise<T>;
}

export interface RunnerServices {
  vault: KnowledgeVault;
  net?: ResearchNet;
  model?: ResearchModel;
  events?: EventBus;
}

export interface RunResult {
  report: ResearchReport | null;
  patch: Partial<ResearchMission>;
}

// Clean article text (Readability strips boilerplate) is dense, so Aeon can use
// more of it per source — richer evidence for claims. Depth over speed.
const MAX_EXCERPT = 2500;

/**
 * Executes ONE research mission (directive §3, Phase-1 depth): plan queries →
 * search → fetch sources → synthesize cited findings → store claims with
 * provenance → produce a report. Every exit records WHY it stopped (§25), and
 * nothing here ever throws to the caller — a failure becomes a blocked mission.
 */
export class ResearchRunner {
  constructor(private readonly s: RunnerServices) {}

  async execute(mission: ResearchMission): Promise<RunResult> {
    const started = now();
    this.s.events?.emit("RESEARCH_STARTED", { missionId: mission.id, question: mission.question });
    const progress = (stage: string, pct: number) =>
      this.s.events?.emit("RESEARCH_PROGRESS", { missionId: mission.id, question: mission.question, stage, pct });

    if (!this.s.net) {
      return this.blocked(mission, "web research unavailable (no network provider)");
    }

    const overBudget = () => now() - started > mission.budget.maxMs;
    // Phase 5 (#3) — pick a methodology for this question (academic / technical /
    // news / general) and tune search + source preference to it.
    const method = classifyMethod(mission.question);
    const cfg = methodConfig(method);
    // Phase 2 — plan targeted search queries from the question (falls back to the
    // raw question + secondaries if no model / on failure).
    progress(`planning (${cfg.label})`, 10);
    const planned = await this.planQueries(mission);
    const queries = cfg.querySuffix ? planned.map((q) => `${q} ${cfg.querySuffix}`) : planned;

    // 1) Search → candidate URLs (deduped, capped by budget).
    progress("searching the web", 25);
    const seen = new Set<string>();
    const candidates: { title: string; url: string }[] = [];
    for (const q of queries) {
      if (overBudget()) break;
      let results: { title: string; url: string }[] = [];
      try {
        results = await withTimeout(this.s.net.webSearch(q), 45_000, "web search");
      } catch {
        /* skip this query */
      }
      for (const r of results) {
        if (r.url && !seen.has(r.url)) {
          seen.add(r.url);
          candidates.push(r);
        }
      }
    }
    if (candidates.length === 0) {
      return this.blocked(mission, "no sources found for the question");
    }

    // 2) Fetch → register sources (capped by budget, time-bounded). Method-preferred
    // source types (e.g. peer-reviewed for academic) are read first.
    progress(`reading ${Math.min(candidates.length, mission.budget.maxSources)} sources`, 45);
    const ranked = preferSources(candidates, cfg.preferredTypes, classifySource);
    const sources: Source[] = [];
    const excerpts: string[] = [];
    for (const c of ranked.slice(0, mission.budget.maxSources)) {
      if (overBudget()) break;
      let page: { ok: boolean; title?: string; text?: string } = { ok: false };
      try {
        page = await withTimeout(this.s.net.fetchUrl(c.url), 45_000, "fetch");
      } catch {
        /* skip */
      }
      if (!page.ok || !page.text) continue;
      const source = this.s.vault.addSource({
        url: c.url,
        title: page.title || c.title || c.url,
        type: classifySource(c.url),
        missionId: mission.id,
      });
      sources.push(source);
      excerpts.push(page.text.slice(0, MAX_EXCERPT));
    }
    if (sources.length === 0) {
      return this.blocked(mission, "sources found but none could be read");
    }

    // 3) EXTRACT — pull the salient, question-relevant facts from each source.
    // These become the evidence behind claims (stronger provenance than a raw
    // page dump) and the focused input to synthesis.
    progress(`extracting from ${sources.length} sources`, 65);
    const evidence = await this.extract(mission, sources, excerpts);

    // 4) SYNTHESIZE cited findings + open questions + recommended next research.
    progress("synthesizing findings", 85);
    const synthesis = await this.synthesize(mission, sources, evidence);

    // 5) Store findings as claims, each carrying its cited sources' evidence.
    // QUALITY over quantity: a claim only reaches "validated" belief when the
    // evidence earns it — corroborated by ≥2 sources OR backed by a high-quality
    // one. Thinly-sourced findings are kept, but as lower-belief "processed".
    const findingIds: string[] = [];
    for (const f of synthesis.findings) {
      const citedIdx = f.cites.length ? f.cites : sources.map((_, i) => i + 1);
      const citedSources = citedIdx.map((n) => sources[n - 1]).filter((s): s is Source => !!s);
      const citedIds = citedSources.map((s) => s.id);
      const bestQuality = citedSources.length ? Math.max(...citedSources.map((s) => s.qualityScore)) : 0;
      const tier = citedSources.length >= 2 || bestQuality >= 0.8 ? "validated" : "processed";
      const claimEvidence = citedIdx
        .map((n) => evidence[n - 1])
        .filter(Boolean)
        .join(" — ")
        .slice(0, 600) || undefined;
      const claim = await this.s.vault.addClaim({
        statement: f.text,
        sourceIds: citedIds.length ? citedIds : sources.map((s) => s.id),
        evidence: claimEvidence,
        tier, // evidence-earned; still capped below "trusted" (owner promotes)
        missionId: mission.id,
      });
      findingIds.push(claim.id);
    }

    const confidence = findingIds.length
      ? findingIds.map((id) => this.s.vault.getClaim(id)?.confidence ?? 0).reduce((a, b) => a + b, 0) / findingIds.length
      : 0.2;
    const stoppedReason =
      sources.length >= (mission.requiredEvidence?.minSources ?? 1)
        ? "answered with the available sources within budget"
        : "stopped with limited evidence (budget/source limits)";

    const report: ResearchReport = {
      id: createId("rpt"),
      missionId: mission.id,
      question: mission.question,
      conclusion: synthesis.conclusion,
      method: cfg.label,
      keyFindings: synthesis.findings.map((f) => f.text),
      sources: sources.map((s) => ({ id: s.id, title: s.title, url: s.url, type: s.type, quality: s.qualityScore })),
      claimIds: findingIds,
      uncertainty: synthesis.uncertainty,
      openQuestions: synthesis.openQuestions?.length ? synthesis.openQuestions : undefined,
      recommendedNext: synthesis.recommendedNext?.length ? synthesis.recommendedNext : undefined,
      confidence,
      stoppedReason,
      createdAt: now(),
    };

    this.s.events?.emit("RESEARCH_COMPLETED", {
      missionId: mission.id,
      question: mission.question,
      findings: findingIds.length,
      sources: sources.length,
      confidence: Math.round(confidence * 100) / 100,
    });

    return {
      report,
      patch: {
        status: "done",
        sourceIds: sources.map((s) => s.id),
        findingIds,
        confidence,
        stoppedReason,
        reportId: report.id,
      },
    };
  }

  private blocked(mission: ResearchMission, reason: string): RunResult {
    this.s.events?.emit("RESEARCH_BLOCKED", { missionId: mission.id, reason });
    return { report: null, patch: { status: "needs_review", stoppedReason: reason } };
  }

  /** Plan targeted search queries from the question (Phase 2). */
  private async planQueries(mission: ResearchMission): Promise<string[]> {
    const fallback = [mission.question, ...(mission.secondaryQuestions ?? [])]
      .filter(Boolean)
      .slice(0, mission.budget.maxSearches);
    if (!this.s.model) return fallback;
    const prompt =
      "You are a research planner. Produce concise web-search queries that would best answer the QUESTION. " +
      `Output at most ${mission.budget.maxSearches}, one per line, no numbering, no prose.\n\n` +
      `QUESTION: ${mission.question}` +
      (mission.secondaryQuestions?.length ? `\nALSO CONSIDER:\n- ${mission.secondaryQuestions.join("\n- ")}` : "");
    try {
      const out = await withTimeout(this.s.model.synthesize(prompt), MODEL_TIMEOUT_MS, "model synthesize");
      const queries = out
        .split("\n")
        .map((l) => l.replace(/^[-*\d.)\s]+/, "").trim())
        .filter((l) => l.length > 2)
        .slice(0, mission.budget.maxSearches);
      return queries.length ? queries : fallback;
    } catch {
      return fallback;
    }
  }

  /** Extract each source's key, question-relevant facts (Phase 2 evidence step). */
  private async extract(mission: ResearchMission, sources: Source[], excerpts: string[]): Promise<string[]> {
    if (!this.s.model) return excerpts.map((e) => e.slice(0, 300));
    const sourceBlock = sources.map((s, i) => `[${i + 1}] (${s.title})\n${excerpts[i]}`).join("\n\n");
    const prompt =
      "Extract only the facts in each SOURCE that are relevant to the QUESTION. " +
      "For each source output a line `[n] <the key facts, faithful to the source>`. " +
      "If a source has nothing relevant, output `[n] (nothing relevant)`. Do not add facts not in the source.\n\n" +
      `QUESTION: ${mission.question}\n\nSOURCES:\n${sourceBlock}`;
    let out = "";
    try {
      out = await withTimeout(this.s.model.synthesize(prompt), MODEL_TIMEOUT_MS, "model synthesize");
    } catch {
      return excerpts.map((e) => e.slice(0, 300));
    }
    // Map "[n] ..." lines back to source indices; fall back to the raw excerpt.
    const byIndex = new Map<number, string>();
    for (const line of out.split("\n")) {
      const m = line.match(/^\s*\[(\d+)\]\s*(.+)$/);
      if (!m) continue;
      const n = Number(m[1]);
      if (n >= 1 && n <= sources.length) byIndex.set(n, m[2]!.trim());
    }
    return sources.map((_, i) => byIndex.get(i + 1) ?? excerpts[i]!.slice(0, 300));
  }

  /**
   * Cited synthesis over the EXTRACTED evidence (Phase 2) — plus open questions
   * and recommended next research. Degrades gracefully with no model.
   */
  private async synthesize(
    mission: ResearchMission,
    sources: Source[],
    evidence: string[],
  ): Promise<{
    conclusion: string;
    findings: { text: string; cites: number[] }[];
    uncertainty?: string;
    openQuestions?: string[];
    recommendedNext?: string[];
  }> {
    if (!this.s.model) {
      return {
        conclusion: `Collected ${sources.length} source(s) relevant to: ${mission.question}`,
        findings: [{ text: `Sources gathered on "${mission.question}" (no synthesis model available).`, cites: sources.map((_, i) => i + 1) }],
      };
    }
    const sourceBlock = sources.map((s, i) => `[${i + 1}] (${s.title})\n${evidence[i]}`).join("\n\n");
    const prompt =
      "You are Aeon, a research intelligence. Answer the QUESTION using ONLY the numbered SOURCES (already " +
      "reduced to their key facts). Never invent facts. Cite every finding by source number in brackets.\n\n" +
      "Use these labels, each on its own line. Write real content on every line — do NOT copy the wording of " +
      "the instructions, and do NOT leave any placeholder text:\n" +
      "CONCLUSION: one short paragraph that directly answers the question.\n" +
      "FINDINGS: 2 to 5 bullet lines below this label. Each bullet is ONE complete factual sentence drawn from " +
      "the sources, ending with its source number(s) in brackets. Example of the shape (not the content): " +
      "'- Worker ants prefer stronger pheromone trails. [1]'\n" +
      "UNCERTAINTY: one sentence on what remains unverified or unclear.\n" +
      "OPEN QUESTIONS: bullet lines of specific questions the sources raise but do not answer.\n" +
      "NEXT: bullet lines of worthwhile follow-up research directions.\n\n" +
      `QUESTION: ${mission.question}\n\nSOURCES:\n${sourceBlock}`;
    let out = "";
    try {
      out = await withTimeout(this.s.model.synthesize(prompt), MODEL_TIMEOUT_MS, "model synthesize");
    } catch {
      out = "";
    }
    return parseSynthesis(out, sources.length, mission.question);
  }
}

/** Parse the model's structured answer; robust to formatting drift. */
export function parseSynthesis(
  raw: string,
  sourceCount: number,
  question: string,
): {
  conclusion: string;
  findings: { text: string; cites: number[] }[];
  uncertainty?: string;
  openQuestions?: string[];
  recommendedNext?: string[];
} {
  // Strip markdown emphasis so `**CONCLUSION:**` etc. still match, but keep `-`/`*`
  // bullet leaders intact (we only remove doubled emphasis markers).
  const text = (raw || "").trim().replace(/\*\*|__/g, "");
  const clip = (s?: string) => {
    const t = (s ?? "").trim();
    return isPlaceholder(t) ? "" : t;
  };
  const conclusion = clip(/CONCLUSION\s*:\s*([\s\S]*?)(?:\nFINDINGS\s*:|\nUNCERTAINTY\s*:|\nOPEN QUESTIONS\s*:|\nNEXT\s*:|$)/i.exec(text)?.[1]);
  const findingsBlock = /FINDINGS\s*:\s*([\s\S]*?)(?:\nUNCERTAINTY\s*:|\nOPEN QUESTIONS\s*:|\nNEXT\s*:|$)/i.exec(text)?.[1] ?? "";
  const uncertainty = clip(/UNCERTAINTY\s*:\s*([\s\S]*?)(?:\nOPEN QUESTIONS\s*:|\nNEXT\s*:|$)/i.exec(text)?.[1]) || undefined;
  const openQuestions = bulletList(/OPEN QUESTIONS\s*:\s*([\s\S]*?)(?:\nNEXT\s*:|$)/i.exec(text)?.[1]);
  const recommendedNext = bulletList(/NEXT\s*:\s*([\s\S]*?)$/i.exec(text)?.[1]);

  const findings: { text: string; cites: number[] }[] = [];
  for (const line of findingsBlock.split("\n")) {
    const m = line.match(/^\s*(?:[-*•]|\d+[.)])\s*(.+)$/); // -, *, •, or "1." / "1)"
    if (!m) continue;
    const body = m[1]!.trim();
    const cites = [...body.matchAll(/\[(\d+)\]/g)]
      .map((c) => Number(c[1]))
      .filter((n) => n >= 1 && n <= sourceCount);
    const clean = body.replace(/\[(\d+)\]/g, "").replace(/\s+/g, " ").trim();
    // Drop template echoes ("<finding>"), lone punctuation ("*"), and other non-facts.
    if (isRealFinding(clean)) findings.push({ text: clean, cites: [...new Set(cites)] });
  }

  // A conclusion is a real synthesized statement; when the label is missing but findings
  // parsed, summarize from them rather than emitting an error-looking placeholder. When
  // NOTHING usable parsed, return no findings — never fabricate a claim to pollute the Vault.
  const finalConclusion = conclusion || (findings.length ? findings.slice(0, 3).map((f) => f.text).join(" ") : `No usable findings for: ${question}`);
  return { conclusion: finalConclusion, findings, uncertainty, openQuestions, recommendedNext };
}

/** A parsed line is a real finding only if it carries actual factual content. */
function isRealFinding(s: string): boolean {
  const t = s.trim();
  if (t.length < 3) return false; // lone punctuation ("*", "-")
  if (!/[a-z]/i.test(t)) return false; // no letters (punctuation/markup only)
  if (/^<.*>$/.test(t)) return false; // literal template placeholder, e.g. "<finding>"
  if (/^\(?(none|n\/?a|nothing|no findings?|placeholder|finding|fact|point)\)?\s*\d*\.?$/i.test(t)) return false;
  return true;
}

/** Detect an echoed instruction/placeholder (e.g. "one short paragraph", "<...>"). */
function isPlaceholder(t: string): boolean {
  if (!t) return true;
  if (/^<.*>$/.test(t)) return true;
  return /^\(?(one short paragraph|what remains|a worthwhile|question raised|finding|n\/?a|none)\b/i.test(t);
}

/** Parse a "- item" bullet list from a block; empty/placeholder lines dropped. */
function bulletList(block?: string): string[] | undefined {
  if (!block) return undefined;
  const items = block
    .split("\n")
    .map((l) => l.match(/^\s*[-*]\s*(.+)$/)?.[1]?.trim())
    .filter((l): l is string => !!l && !/^\(?(none|n\/a|nothing)/i.test(l));
  return items.length ? items : undefined;
}

/** Heuristic source-type from a URL's host (directive §9). */
export function classifySource(url: string): SourceType {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return "unknown";
  }
  if (/\.gov(\.|$)/.test(host)) return "government";
  if (/(arxiv\.org|doi\.org|ncbi\.nlm\.nih\.gov|pubmed|nature\.com|sciencedirect|springer|ieee\.org)/.test(host)) return "peer_reviewed";
  if (/(w3\.org|ietf\.org|iso\.org|ecma-international)/.test(host)) return "standard";
  if (/(docs\.|developer\.|\.dev$|readthedocs|github\.com|mozilla\.org)/.test(host)) return "official_docs";
  if (/(reuters|apnews|bbc\.|nytimes|wsj\.|bloomberg|theguardian|npr\.org)/.test(host)) return "journalism";
  if (/(wikipedia\.org|stackexchange|stackoverflow|reddit\.com|medium\.com|quora)/.test(host)) return "community";
  return "unknown";
}
