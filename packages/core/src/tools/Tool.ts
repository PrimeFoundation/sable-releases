import type { z } from "zod";
import { Permission, type ToolSpec } from "@sable/shared";
import { zodToJsonSchema } from "./jsonSchema.js";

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

/** Describe a tool to a model's tool-calling API (name, description, JSON schema). */
export function toToolSpec(tool: Tool): ToolSpec {
  return {
    name: tool.name,
    description: tool.description,
    parameters: zodToJsonSchema(tool.schema),
  };
}
