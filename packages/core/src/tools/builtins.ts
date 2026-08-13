import { z } from "zod";
import { Permission } from "@sable/shared";
import type { MemoryCategory } from "../memory/MemorySystem.js";
import type { Tool, ToolContext, ToolResult } from "./Tool.js";

/** Read the current date and time. Safe (READ), no side effects, no network. */
export class CurrentTimeTool implements Tool<Record<string, never>> {
  name = "current_time";
  description = "Get the current local date and time.";
  permissions = [Permission.READ];
  schema = z.object({});

  async execute(): Promise<ToolResult> {
    const now = new Date();
    return {
      ok: true,
      data: {
        iso: now.toISOString(),
        local: now.toLocaleString(),
        timezoneOffsetMinutes: now.getTimezoneOffset(),
      },
    };
  }
}

/**
 * Evaluate a basic arithmetic expression. ANALYZE only, and hardened: the input
 * is whitelisted to math characters before evaluation, so no arbitrary code can
 * run through it.
 */
export class CalculatorTool implements Tool<{ expression: string }> {
  name = "calculate";
  description =
    "Evaluate a basic ARITHMETIC expression (+ - * / % parentheses), e.g. '4 + 3 * 2'. " +
    "Use ONLY when the user gives an actual numeric calculation to compute — never for " +
    "open-ended, conceptual, or capability questions.";
  permissions = [Permission.ANALYZE];
  schema = z.object({ expression: z.string() });

  async execute(input: { expression: string }): Promise<ToolResult> {
    const expr = input.expression.trim();
    if (!/^[0-9+\-*/%.()\s]+$/.test(expr)) {
      return { ok: false, error: "Expression may only contain numbers and + - * / % ( )." };
    }
    try {
      // eslint-disable-next-line no-new-func
      const value = Function(`"use strict"; return (${expr});`)() as unknown;
      if (typeof value !== "number" || !Number.isFinite(value)) {
        return { ok: false, error: "Expression did not evaluate to a finite number." };
      }
      return { ok: true, data: { expression: expr, result: value } };
    } catch {
      return { ok: false, error: "Could not evaluate the expression." };
    }
  }
}

const CATEGORIES = [
  "identity",
  "preference",
  "goal",
  "project",
  "relationship",
  "event",
  "skill",
  "fact",
  "other",
] as const;

/**
 * Explicitly save something to long-term memory. Declares MEMORY_WRITE, which is
 * auto-granted (like the research Vault) — so the write is never blocked on a
 * per-note prompt, keeping Sable autonomous, while still flowing through the
 * PermissionManager so each save emits PERMISSION_REQUESTED/DECIDED audit events.
 * This is the model-driven memory write; the passive reflection loop
 * (MemoryReflector) writes on its own internal path and is not gated here.
 */
export class SaveNoteTool implements Tool<{ text: string; category?: MemoryCategory }> {
  name = "save_note";
  description = "Save a durable note to long-term memory when the user asks you to remember something.";
  // Auto-granted local memory write: no blocking prompt, but declared so the
  // write is audited rather than invisible.
  permissions = [Permission.MEMORY_WRITE];
  schema = z.object({ text: z.string(), category: z.enum(CATEGORIES).optional() });

  constructor(private readonly save: (text: string, category: MemoryCategory) => Promise<boolean>) {}

  async execute(input: { text: string; category?: MemoryCategory }, _ctx: ToolContext): Promise<ToolResult> {
    const added = await this.save(input.text, input.category ?? "other");
    return { ok: true, data: { saved: added, text: input.text, note: added ? "stored" : "already known" } };
  }
}
