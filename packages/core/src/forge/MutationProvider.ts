/**
 * The privileged seam for ACTUALLY changing Sable's source — always in an
 * isolated git branch, never the working checkout in place. Like ForgeProvider,
 * the implementation lives in the Electron main process (the development
 * environment) with filesystem + git access confined to the repository; core
 * depends only on this interface. When absent, self-modification is simply
 * unavailable and SelfModifier reports "blocked".
 *
 * Nothing here can reach the running system: it writes to a throwaway branch and
 * validates. Merging/deploying a validated branch is a separate, later phase.
 * "Sable must be able to break itself without permanently destroying itself."
 */
import type { CheckName, CheckResult } from "./Forge.js";

export interface MutationProvider {
  /** The branch currently checked out (to return to after isolated work). */
  currentBranch(): Promise<string>;
  /** Create and switch to a fresh work branch off the current HEAD. */
  createWorkBranch(name: string): Promise<{ branch: string; from: string }>;
  /** Write a file (create or overwrite), confined to the repository. */
  writeFile(path: string, content: string): Promise<void>;
  /** Delete a file, confined to the repository. */
  deleteFile(path: string): Promise<void>;
  /**
   * Stage exactly the given paths (and no others) and commit on the current
   * (work) branch. Staging is scoped to the edit set so an unrelated stray file
   * can never be swept into a self-modification commit.
   */
  commit(message: string, paths: string[]): Promise<{ hash: string }>;
  /** Run one whitelisted validation check (reuses the Forge runner). */
  runCheck(check: CheckName): Promise<CheckResult>;
  /** Switch back to a branch (used to leave the isolated work branch). */
  switchBranch(branch: string): Promise<void>;
  /** Discard a work branch entirely — the rollback primitive. */
  discardBranch(branch: string): Promise<void>;

  // --- Phase 5: deploy (promote a validated branch into the base branch) ---
  /** Resolve a ref to its commit hash — used to record a rollback point. */
  revParse?(ref: string): Promise<string>;
  /** Merge a work branch into the CURRENT branch. On conflict it aborts the
   *  merge and returns { ok:false, conflict:true } — the base is left untouched. */
  mergeBranch?(branch: string): Promise<{ ok: boolean; conflict: boolean; detail?: string }>;
  /** Hard-reset the current branch to a commit — the deploy rollback primitive. */
  resetHard?(ref: string): Promise<void>;
}
