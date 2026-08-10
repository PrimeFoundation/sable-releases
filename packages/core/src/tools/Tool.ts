import type { z } from "zod";
import { Permission } from "@sable/shared";

export interface ToolContext {
  traceId?: string;
  signal?: AbortSignal;
}

export interface ToolResult {
  ok: boolean;
  data?: unknown;
  error?: string;
}

/**
 * A capability Sable can invoke. Every tool declares the permissions it needs
 * up front — the registry enforces them before execute() ever runs, so no tool
 * can quietly exceed its remit. `schema` is a zod schema used both to validate
 * input and to describe the tool to a model.
 */
export interface Tool<TInput = unknown> {
  name: string;
  description: string;
  schema: z.ZodType<TInput>;
  permissions: Permission[];
  execute(input: TInput, ctx: ToolContext): Promise<ToolResult>;
}

/** Convert a tool's zod schema into a loose JSON description for a model. */
export function toToolSpec(tool: Tool): {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
} {
  return {
    name: tool.name,
    description: tool.description,
    parameters: { type: "object", note: "described by the tool's zod schema" },
  };
}
