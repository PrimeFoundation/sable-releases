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

/**
 * Phase 1 (Code Awareness) capability surface. Everything here is READ-ONLY.
 * Write/git/test/build/deploy methods are intentionally absent until their
 * phases are authorized and implemented.
 */
export interface ForgeProvider {
  /** A structured map of the repository: languages, packages, modules, tests. */
  projectMap(): Promise<ProjectMap>;
  /** Search source for a pattern; returns file:line hits. */
  search(query: string, opts?: { glob?: string; limit?: number }): Promise<SearchHit[]>;
  /** Read a source file (bounded), confined to the repository. */
  readSource(path: string, opts?: { start?: number; end?: number }): Promise<SourceFile>;
  /** List repository files, optionally filtered by a simple glob substring. */
  listFiles(glob?: string): Promise<string[]>;
}
