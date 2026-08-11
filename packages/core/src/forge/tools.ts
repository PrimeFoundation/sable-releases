import { z } from "zod";
import { Permission } from "@sable/shared";
import type { Tool, ToolResult } from "../tools/Tool.js";
import type { ForgeProvider, CheckName } from "./Forge.js";
import { extractReferences, primarySuspects } from "./diagnose.js";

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

/**
 * Phase 2 developer-awareness tools. Still owner-gated. `inspect_history` and
 * `read_diff` are read-only (SELF_INSPECT). `run_check` executes the repo's own
 * validation scripts — non-destructive, but running a process is EXECUTE, so it
 * requires BOTH EXECUTE and SELF_INSPECT. There is no arbitrary-command tool.
 */

export class InspectHistoryTool implements Tool<Record<string, never>> {
  name = "inspect_history";
  description = "Read Sable's own version-control state: current branch, recent commits, and uncommitted changes.";
  permissions = [Permission.SELF_INSPECT];
  schema = z.object({});
  constructor(private readonly forge: ForgeProvider) {}
  async execute(): Promise<ToolResult> {
    if (!this.forge.gitInfo) return { ok: false, error: "History inspection is unavailable in this environment." };
    try {
      return { ok: true, data: await this.forge.gitInfo({ limit: 15 }) };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
}

export class ReadDiffTool implements Tool<{ path?: string }> {
  name = "read_diff";
  description = "Read Sable's current uncommitted working-tree changes (optionally scoped to one file path).";
  permissions = [Permission.SELF_INSPECT];
  schema = z.object({ path: z.string().optional() });
  constructor(private readonly forge: ForgeProvider) {}
  async execute(input: { path?: string }): Promise<ToolResult> {
    if (!this.forge.diff) return { ok: false, error: "Diff is unavailable in this environment." };
    try {
      return { ok: true, data: await this.forge.diff(input.path) };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
}

const CHECKS = ["test", "typecheck", "build", "lint"] as const;

/**
 * Sable's SYSTEMS CHECK — a one-call self-diagnostic. Runs its own validation
 * gauntlet (typecheck + tests + build) against itself and reports overall
 * health plus any detected failures. A failing test or type error IS a detected
 * bug: this is how Sable notices it's broken. Non-destructive; requires EXECUTE
 * + SELF_INSPECT like run_check.
 */
export class SelfCheckTool implements Tool<{ checks?: CheckName[] }> {
  name = "self_check";
  description =
    "Run Sable's systems check on itself: typecheck, tests, and build, plus repo state. Reports overall " +
    "health and any detected failures (a failing test or type error is a detected bug). Use to answer " +
    "'are you healthy?' or to find what's currently broken before diagnosing it.";
  // Whitelisted, non-destructive validation (typecheck/tests/build) — a form of
  // self-inspection, not arbitrary execution. Auto-granted so background health
  // monitoring never prompts. The main process still whitelists which checks run.
  permissions = [Permission.SELF_INSPECT];
  schema = z.object({ checks: z.array(z.enum(CHECKS)).optional() });
  constructor(private readonly forge: ForgeProvider) {}
  async execute(input: { checks?: CheckName[] }): Promise<ToolResult> {
    if (!this.forge.runCheck) return { ok: false, error: "Systems check is unavailable in this environment." };
    const checks = input.checks ?? (["typecheck", "test", "build"] as CheckName[]);
    try {
      const results = [];
      for (const c of checks) results.push(await this.forge.runCheck(c));
      const git = this.forge.gitInfo ? await this.forge.gitInfo({ limit: 1 }).catch(() => undefined) : undefined;
      const failures = results.filter((r) => !r.ok);
      return {
        ok: true,
        data: {
          healthy: failures.length === 0,
          summary:
            failures.length === 0
              ? `All ${results.length} checks passed — Sable is healthy.`
              : `${failures.length} of ${results.length} checks FAILED: ${failures.map((f) => f.check).join(", ")}.`,
          checks: results.map((r) => ({ check: r.check, ok: r.ok, exitCode: r.exitCode, durationMs: r.durationMs, timedOut: r.timedOut })),
          // Detected problems, each with a tail of output AND the file
          // references parsed from it — the starting points for a fix.
          issues: failures.map((f) => ({
            check: f.check,
            output: f.output.slice(-1500),
            // Source files first (the likely bug), test files after.
            referencedFiles: primarySuspects(extractReferences(f.output)),
          })),
          repo: git ? { branch: git.branch, clean: git.clean } : undefined,
        },
      };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
}

export class RunCheckTool implements Tool<{ check: CheckName }> {
  name = "run_check";
  description =
    "Run one of Sable's own validation checks against itself: test | typecheck | build | lint. " +
    "Non-destructive (runs the repo's npm script only). Use to verify Sable is healthy or to diagnose a problem.";
  // Whitelisted, non-destructive validation — self-inspection, not arbitrary
  // execution. Auto-granted (see DEFAULT_POLICY); the main process whitelists
  // exactly which npm scripts may run, so this can't become a code-exec hole.
  permissions = [Permission.SELF_INSPECT];
  schema = z.object({ check: z.enum(CHECKS) });
  constructor(private readonly forge: ForgeProvider) {}
  async execute(input: { check: CheckName }): Promise<ToolResult> {
    if (!this.forge.runCheck) return { ok: false, error: "Self-validation is unavailable in this environment." };
    try {
      const res = await this.forge.runCheck(input.check);
      // The tool call itself succeeds; res.ok reports whether the check passed.
      return { ok: true, data: res };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
}
