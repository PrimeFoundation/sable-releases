import { z } from "zod";
import { Permission } from "@sable/shared";
import type { Tool, ToolResult } from "../tools/Tool.js";
import type { KnowledgeBase } from "./KnowledgeBase.js";

/**
 * Lets the model ground answers in the user's OWN documents. Reading the local
 * knowledge index is analysis-level (no external action, no mutation), so it
 * needs only ANALYZE. Returns the most relevant passages with their sources so
 * Sable can cite them.
 */
export class SearchKnowledgeTool implements Tool<{ query: string; topK?: number }> {
  name = "search_knowledge";
  description =
    "Search the user's ingested documents / knowledge base for passages relevant to a query. Returns the " +
    "most relevant excerpts WITH their sources. Use this to answer from the user's own files instead of " +
    "guessing, and cite the sources you use.";
  permissions = [Permission.ANALYZE];
  schema = z.object({ query: z.string(), topK: z.number().int().min(1).max(20).optional() });
  constructor(private readonly kb: KnowledgeBase) {}
  async execute(input: { query: string; topK?: number }): Promise<ToolResult> {
    try {
      const passages = await this.kb.search(input.query, input.topK ?? 5, 0);
      return {
        ok: true,
        data: {
          count: passages.length,
          passages: passages.map((p) => ({ source: p.source ?? p.docId, score: Number(p.score.toFixed(3)), text: p.text })),
        },
      };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
}
