import { createId, now } from "@sable/shared";
import type { EventBus } from "../events/EventBus.js";
import type { KnowledgeVault, Source, SourceType } from "./KnowledgeVault.js";
import type { ResearchMission } from "./Mission.js";
import type { ResearchReport } from "./ResearchReport.js";

/** Web access for research — a thin projection of the app's NetProvider. */
export interface ResearchNet {
  webSearch(query: string): Promise<{ title: string; url: string }[]>;
  fetchUrl(url: string): Promise<{ ok: boolean; title?: string; text?: string }>;
}

/** Synthesis over gathered sources — wired to the active model provider. */
export interface ResearchModel {
  synthesize(prompt: string): Promise<string>;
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

const MAX_EXCERPT = 1200;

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

    if (!this.s.net) {
      return this.blocked(mission, "web research unavailable (no network provider)");
    }

    const overBudget = () => now() - started > mission.budget.maxMs;
    const queries = [mission.question, ...(mission.secondaryQuestions ?? [])].slice(0, mission.budget.maxSearches);

    // 1) Search → candidate URLs (deduped, capped by budget).
    const seen = new Set<string>();
    const candidates: { title: string; url: string }[] = [];
    for (const q of queries) {
      if (overBudget()) break;
      let results: { title: string; url: string }[] = [];
      try {
        results = await this.s.net.webSearch(q);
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

    // 2) Fetch → register sources (capped by budget, time-bounded).
    const sources: Source[] = [];
    const excerpts: string[] = [];
    for (const c of candidates.slice(0, mission.budget.maxSources)) {
      if (overBudget()) break;
      let page: { ok: boolean; title?: string; text?: string } = { ok: false };
      try {
        page = await this.s.net.fetchUrl(c.url);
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

    // 3) Synthesize cited findings and 4) store them as claims with provenance.
    const synthesis = await this.synthesize(mission, sources, excerpts);
    const findingIds: string[] = [];
    for (const f of synthesis.findings) {
      const citedIds = f.cites.map((n) => sources[n - 1]?.id).filter((id): id is string => !!id);
      const claim = await this.s.vault.addClaim({
        statement: f.text,
        sourceIds: citedIds.length ? citedIds : sources.map((s) => s.id),
        tier: "validated", // capped; Sable/owner promote to trusted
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
      keyFindings: synthesis.findings.map((f) => f.text),
      sources: sources.map((s) => ({ id: s.id, title: s.title, url: s.url, type: s.type, quality: s.qualityScore })),
      claimIds: findingIds,
      uncertainty: synthesis.uncertainty,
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

  /** Ask the model for a cited synthesis; degrade gracefully if no model. */
  private async synthesize(
    mission: ResearchMission,
    sources: Source[],
    excerpts: string[],
  ): Promise<{ conclusion: string; findings: { text: string; cites: number[] }[]; uncertainty?: string }> {
    if (!this.s.model) {
      // No model: still capture provenance with a single low-confidence finding.
      return {
        conclusion: `Collected ${sources.length} source(s) relevant to: ${mission.question}`,
        findings: [{ text: `Sources gathered on "${mission.question}" (no synthesis model available).`, cites: sources.map((_, i) => i + 1) }],
      };
    }
    const sourceBlock = sources.map((s, i) => `[${i + 1}] (${s.title})\n${excerpts[i]}`).join("\n\n");
    const prompt =
      "You are Aeon, a research intelligence. Answer the QUESTION using ONLY the numbered SOURCES. " +
      "Never invent facts that are not supported by the sources. Cite every finding by source number in brackets, e.g. [1] or [2][3].\n\n" +
      "Respond EXACTLY in this format:\n" +
      "CONCLUSION: <one short paragraph>\n" +
      "FINDINGS:\n- <finding> [n]\n- <finding> [n]\n" +
      "UNCERTAINTY: <what remains unverified or unclear>\n\n" +
      `QUESTION: ${mission.question}\n\nSOURCES:\n${sourceBlock}`;
    let out = "";
    try {
      out = await this.s.model.synthesize(prompt);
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
): { conclusion: string; findings: { text: string; cites: number[] }[]; uncertainty?: string } {
  const text = (raw || "").trim();
  const conclusion = /CONCLUSION:\s*([\s\S]*?)(?:\nFINDINGS:|\nUNCERTAINTY:|$)/i.exec(text)?.[1]?.trim() || "";
  const findingsBlock = /FINDINGS:\s*([\s\S]*?)(?:\nUNCERTAINTY:|$)/i.exec(text)?.[1] ?? "";
  const uncertainty = /UNCERTAINTY:\s*([\s\S]*?)$/i.exec(text)?.[1]?.trim() || undefined;

  const findings: { text: string; cites: number[] }[] = [];
  for (const line of findingsBlock.split("\n")) {
    const m = line.match(/^\s*[-*]\s*(.+)$/);
    if (!m) continue;
    const body = m[1]!.trim();
    const cites = [...body.matchAll(/\[(\d+)\]/g)]
      .map((c) => Number(c[1]))
      .filter((n) => n >= 1 && n <= sourceCount);
    const clean = body.replace(/\[(\d+)\]/g, "").replace(/\s+/g, " ").trim();
    if (clean) findings.push({ text: clean, cites: [...new Set(cites)] });
  }

  if (findings.length === 0) {
    // Model produced nothing parseable — keep provenance with a fallback finding.
    findings.push({ text: `Gathered sources relevant to "${question}".`, cites: Array.from({ length: sourceCount }, (_, i) => i + 1) });
  }
  return { conclusion: conclusion || `Findings gathered for: ${question}`, findings, uncertainty };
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
