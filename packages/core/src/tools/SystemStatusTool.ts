import { z } from "zod";
import { Permission } from "@sable/shared";
import type { Tool, ToolContext, ToolResult } from "./Tool.js";

/**
 * The one concrete tool shipped in v0.1. It reads (never mutates) live system
 * status, so it needs only READ — a demonstration that the permission model is
 * real and that tools are scoped from day one.
 */
export class SystemStatusTool implements Tool<{ verbose?: boolean }> {
  name = "system_status";
  description = "Report Sable's current runtime status (core, model, memory, tools, agents).";
  permissions = [Permission.READ];
  schema = z.object({ verbose: z.boolean().optional() });

  constructor(private readonly snapshot: () => Record<string, unknown>) {}

  async execute(input: { verbose?: boolean }, _ctx: ToolContext): Promise<ToolResult> {
    const data = this.snapshot();
    return {
      ok: true,
      data: input.verbose ? data : { core: data.core, model: data.model, system: data.system },
    };
  }
}
