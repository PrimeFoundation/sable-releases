import { z } from "zod";
import { Permission } from "@sable/shared";
import type { Tool, ToolResult } from "../tools/Tool.js";
import type { Aeon } from "./Aeon.js";

/**
 * Sable → Aeon: hand a research question to the brother intelligence. Aeon
 * investigates (web sources → cited synthesis → Knowledge Vault) and reports
 * back. Marked EXTERNAL_ACTION + RESEARCH_WEB because it reaches the network;
 * the research budget (not a per-call prompt) is the safety.
 */
export class DispatchResearchTool
  implements Tool<{ objective: string; question: string; secondaryQuestions?: string[]; depth?: number }>
{
  name = "dispatch_research";
  description =
    "Dispatch a research mission to Aeon, Sable's research intelligence. Use when a question needs real " +
    "investigation across web sources rather than a guess. Returns a cited conclusion, key findings with " +
    "sources, and a confidence — all stored in the Knowledge Vault with provenance.";
  permissions = [Permission.RESEARCH_WEB];
  schema = z.object({
    objective: z.string().describe("What the research should accomplish."),
    question: z.string().describe("The primary question to answer."),
    secondaryQuestions: z.array(z.string()).max(5).optional(),
    depth: z.number().int().min(1).max(5).optional().describe("1 quick … 5 deep. Default 2."),
  });
  constructor(private readonly aeon: Aeon) {}
  async execute(input: { objective: string; question: string; secondaryQuestions?: string[]; depth?: number }): Promise<ToolResult> {
    try {
      const { mission, report } = await this.aeon.dispatchAndRun({
        objective: input.objective,
        question: input.question,
        secondaryQuestions: input.secondaryQuestions,
        depth: (input.depth as 1 | 2 | 3 | 4 | 5) ?? 2,
        origin: "sable",
      });
      if (!report) {
        const m = this.aeon.getMission(mission.id);
        return { ok: false, error: `Research could not complete: ${m?.stoppedReason ?? "blocked"}` };
      }
      return {
        ok: true,
        data: {
          missionId: mission.id,
          conclusion: report.conclusion,
          keyFindings: report.keyFindings,
          sources: report.sources.map((s) => ({ title: s.title, url: s.url, type: s.type })),
          confidence: Number(report.confidence.toFixed(2)),
          uncertainty: report.uncertainty,
          openQuestions: report.openQuestions,
          recommendedNext: report.recommendedNext,
          stoppedReason: report.stoppedReason,
        },
      };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
}

/**
 * Sable → Aeon's Vault: retrieve what the system already knows about something,
 * WITH provenance and confidence (never a bare assertion). Read-only and local,
 * so it needs only RESEARCH_READ.
 */
export class QueryKnowledgeVaultTool implements Tool<{ query: string; topK?: number }> {
  name = "query_knowledge_vault";
  description =
    "Query Aeon's Knowledge Vault for what the system already knows about a topic. Returns claims WITH their " +
    "sources, confidence, and belief level (known/likely/possible/…). Prefer this over guessing, and cite what " +
    "you use. If the Vault lacks it, consider dispatch_research.";
  permissions = [Permission.RESEARCH_READ];
  schema = z.object({ query: z.string(), topK: z.number().int().min(1).max(20).optional() });
  constructor(private readonly aeon: Aeon) {}
  async execute(input: { query: string; topK?: number }): Promise<ToolResult> {
    try {
      const hits = await this.aeon.queryVault(input.query, input.topK ?? 5);
      return {
        ok: true,
        data: {
          count: hits.length,
          claims: hits.map((h) => ({
            statement: h.claim.statement,
            belief: h.claim.epistemic,
            confidence: Number(h.claim.confidence.toFixed(2)),
            sources: h.sources.map((s) => ({ title: s.title, url: s.url, type: s.type })),
            related: h.related?.length ? h.related.map((r) => `${r.kind}: ${r.statement}`) : undefined,
          })),
        },
      };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
}
