/**
 * The Forge — Sable's self-engineering subsystem: the first-class capability for
 * understanding and (eventually) modifying its own software. This file defines
 * the SEAM. Phase 1 exposes read-only codebase intelligence; later phases add
 * modification, tests, git, build, deploy, and rollback behind the SELF_*
 * permissions (see docs/EVOLUTION.md).
 *
 * The implementation is privileged (filesystem/git/process access) and lives in
 * the Electron main process — deliberately OUTSIDE the sandboxed renderer, and
 * conceptually the "development environment" separate from the production
 * runtime. Core depends only on this interface; in headless/packaged contexts
 * without a source tree there is simply no ForgeProvider, so the tools aren't
 * registered.
 */

export interface ProjectMap {
  root: string;
  languages: { language: string; files: number }[];
  packages: { name: string; path: string; description?: string }[];
  /** Top-level source areas (the module tree at a glance). */
  modules: { path: string; files: number }[];
  tests: number;
  buildScripts: string[];
  fileCount: number;
  summary: string;
}

export interface SearchHit {
  path: string;
  line: number;
  text: string;
}

export interface SourceFile {
  path: string;
  content: string;
  lines: number;
  truncated: boolean;
}

/** Read-only view of the repository's version-control state (Phase 2). */
export interface GitInfo {
  branch: string;
  /** Recent commits, newest first: "<shorthash> <subject>". */
  commits: string[];
  /** Working-tree changes as porcelain lines ("M path", "?? path"), if any. */
  changes: string[];
  clean: boolean;
}

/** Source-tree self-validation checks (need the repo — dev, or the update pipeline). */
export type SourceCheck = "test" | "typecheck" | "build" | "lint";
/** Runtime health checks — always available, in-process, no source tree required. */
export type RuntimeCheck = "provider" | "storage" | "vault" | "memory";
/** Every self-check Sable may run against itself (source regressions + runtime health). */
export type CheckName = SourceCheck | RuntimeCheck;

/** True for the in-process runtime health checks (as opposed to source-tree checks). */
export const RUNTIME_CHECKS: readonly RuntimeCheck[] = ["provider", "storage", "vault", "memory"];
export function isRuntimeCheck(c: CheckName): c is RuntimeCheck {
  return (RUNTIME_CHECKS as readonly string[]).includes(c);
}

/**
 * Result of running one whitelisted validation check. Non-destructive: it only
 * runs the repository's own npm script and reports what happened.
 */
export interface CheckResult {
  check: CheckName;
  ok: boolean;
  exitCode: number | null;
  /** Combined stdout+stderr, tail-trimmed to a bounded size. */
  output: string;
  timedOut: boolean;
  durationMs: number;
}

/**
 * The Forge capability surface.
 *
 * Phase 1 (Code Awareness) — READ-ONLY inspection of the source tree.
 * Phase 2 (Developer Awareness) — READ-ONLY git inspection + running the
 *   repository's OWN validation scripts (non-destructive; no arbitrary shell).
 *
 * Write/modify/deploy methods remain intentionally absent until their phases are
 * authorized and implemented. Nothing here can change Sable's source.
 */
export interface ForgeProvider {
  // --- Phase 1: code awareness ---
  /** A structured map of the repository: languages, packages, modules, tests. */
  projectMap(): Promise<ProjectMap>;
  /** Search source for a pattern; returns file:line hits. */
  search(query: string, opts?: { glob?: string; limit?: number }): Promise<SearchHit[]>;
  /** Read a source file (bounded), confined to the repository. */
  readSource(path: string, opts?: { start?: number; end?: number }): Promise<SourceFile>;
  /** List repository files, optionally filtered by a simple glob substring. */
  listFiles(glob?: string): Promise<string[]>;

  // --- Phase 2: developer awareness (read-only + whitelisted validation) ---
  /** Read the repository's version-control state (branch, recent commits, changes). */
  gitInfo?(opts?: { limit?: number }): Promise<GitInfo>;
  /** Read the current working-tree diff (optionally a single path), bounded. */
  diff?(path?: string): Promise<{ diff: string; truncated: boolean }>;
  /**
   * Run ONE whitelisted validation check (test/typecheck/build/lint) against
   * Sable itself. Non-destructive: it only runs the repo's own npm script and
   * reports the outcome. No arbitrary commands — the caller picks from the set.
   */
  runCheck?(check: CheckName): Promise<CheckResult>;
}
