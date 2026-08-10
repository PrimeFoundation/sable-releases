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
  /** Stage everything and commit on the current (work) branch. */
  commitAll(message: string): Promise<{ hash: string }>;
  /** Run one whitelisted validation check (reuses the Forge runner). */
  runCheck(check: CheckName): Promise<CheckResult>;
  /** Switch back to a branch (used to leave the isolated work branch). */
  switchBranch(branch: string): Promise<void>;
  /** Discard a work branch entirely — the rollback primitive. */
  discardBranch(branch: string): Promise<void>;
}
