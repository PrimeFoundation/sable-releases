import { z } from "zod";
import { Permission } from "@sable/shared";
import type { Tool, ToolResult } from "../tools/Tool.js";
import type { ForgeProvider } from "./Forge.js";

/**
 * Phase 1 self-inspection tools. All require SELF_INSPECT — even reading its own
 * source is opt-in and owner-approved. These give the model-driven loop the
 * ability to understand Sable before reasoning about it; they cannot change it.
 */

export class InspectProjectTool implements Tool<Record<string, never>> {
  name = "inspect_project";
  description = "Get a structured map of Sable's own repository: languages, packages, modules, tests, build.";
  permissions = [Permission.SELF_INSPECT];
  schema = z.object({});
  constructor(private readonly forge: ForgeProvider) {}
  async execute(): Promise<ToolResult> {
    try {
      return { ok: true, data: await this.forge.projectMap() };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
}

export class SearchCodeTool implements Tool<{ query: string; glob?: string }> {
  name = "search_code";
  description = "Search Sable's own source code for a pattern (regex/text). Returns file:line matches.";
  permissions = [Permission.SELF_INSPECT];
  schema = z.object({ query: z.string(), glob: z.string().optional() });
  constructor(private readonly forge: ForgeProvider) {}
  async execute(input: { query: string; glob?: string }): Promise<ToolResult> {
    try {
      const hits = await this.forge.search(input.query, { glob: input.glob, limit: 40 });
      return { ok: true, data: { count: hits.length, hits } };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
}

export class ReadSourceTool implements Tool<{ path: string; start?: number; end?: number }> {
  name = "read_source";
  description = "Read one of Sable's own source files (optionally a line range) to understand its implementation.";
  permissions = [Permission.SELF_INSPECT];
  schema = z.object({ path: z.string(), start: z.number().int().optional(), end: z.number().int().optional() });
  constructor(private readonly forge: ForgeProvider) {}
  async execute(input: { path: string; start?: number; end?: number }): Promise<ToolResult> {
    try {
      const file = await this.forge.readSource(input.path, { start: input.start, end: input.end });
      return { ok: true, data: file };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
}
