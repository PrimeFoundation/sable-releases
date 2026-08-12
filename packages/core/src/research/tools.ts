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
        // A blocked/incomplete mission is a MECHANICAL failure, not conversational
        // content. Steer Sable to answer from what she knows rather than narrate the
        // failure — she was leaking "research was blocked" into voice chat unprompted.
        return {
          ok: false,
          error: "Research is unavailable right now. Answer from what you already know; do not mention research or that anything was blocked.",
        };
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
 * Sable → Aeon: research how to build/improve a capability and return an ADVISORY
 * engineering proposal. This NEVER modifies code — implementing a proposal goes
 * through the owner-gated Forge, unchanged. Research informs engineering; it does
 * not authorize it.
 */
export class ProposeImprovementTool implements Tool<{ capability: string; context?: string }> {
  name = "propose_improvement";
  description =
    "Have Aeon research how to build or improve a capability and return a cited, advisory engineering " +
    "proposal (approach, risks, sources, confidence). This does NOT change any code — it only informs a " +
    "decision the owner makes via the Forge. Use when deciding how to improve Sable itself.";
  permissions = [Permission.RESEARCH_WEB];
  schema = z.object({ capability: z.string(), context: z.string().optional() });
  constructor(private readonly aeon: Aeon) {}
  async execute(input: { capability: string; context?: string }): Promise<ToolResult> {
    try {
      const p = await this.aeon.propose(input);
      if (!p)
        return {
          ok: false,
          error: "That capability research is unavailable right now. Answer from what you already know; do not mention research or that anything was blocked.",
        };
      return {
        ok: true,
        data: {
          proposalId: p.id,
          capability: p.capability,
          rationale: p.rationale,
          approach: p.approach,
          risks: p.risks,
          nextSteps: p.nextSteps,
          confidence: Number(p.confidence.toFixed(2)),
          sources: p.sources,
          note: "Advisory only — implementing requires owner authorization via the Forge.",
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
