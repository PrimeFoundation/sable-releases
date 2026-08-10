/**
 * The privileged MutationProvider — Sable's actual write power over its own
 * source. Runs in the Electron MAIN process, repo-confined, and only ever works
 * on an ISOLATED git branch. This module has no policy of its own: it is the
 * hands, not the judgment. All judgment (Constitution, tiers, approval,
 * validation, rollback) lives in @sable/core's SelfModifier, which is the ONLY
 * thing that should drive these primitives.
 *
 * SAFETY NOTE ON WIRING: these primitives must never be exposed raw to the
 * renderer (that would bypass the policy gate). Activation means running the
 * SelfModifier in main against this provider and exposing only a single
 * high-level "apply a classified proposal" call — a deliberate, owner-gated step.
 * Until then this module is dormant: nothing calls it.
 */
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { runCheck as forgeRunCheck } from "./forge.js";

const MAX_WRITE_BYTES = 512 * 1024;

function repoRoot(): string {
  // Test/tooling override — lets an integration test point the real engine at a
  // throwaway repo. Never set in normal app runs.
  if (process.env.SABLE_REPO_ROOT) return process.env.SABLE_REPO_ROOT;
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, "packages")) && fs.existsSync(path.join(dir, "apps"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

function git(args: string[]): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(
      "git",
      args,
      { cwd: repoRoot(), timeout: 20_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024, shell: false },
      (err, stdout, stderr) => {
        const e = err as (Error & { code?: number }) | null;
        resolve({ code: typeof e?.code === "number" ? e.code : e ? 1 : 0, out: `${stdout ?? ""}${stderr ?? ""}`.trim() });
      },
    );
  });
}

async function gitOrThrow(args: string[], context: string): Promise<string> {
  const { code, out } = await git(args);
  if (code !== 0) throw new Error(`${context}: ${out || `git ${args[0]} failed`}`);
  return out;
}

/** Resolve a repo-relative path, refusing anything outside the repository. */
function resolveInRepo(p: string): string {
  const root = repoRoot();
  const abs = path.resolve(root, p);
  if (!abs.startsWith(root + path.sep) && abs !== root) throw new Error("Path is outside the repository");
  return abs;
}

/** Repo-relative, forward-slashed path (for passing to git). */
function rel(abs: string): string {
  return path.relative(repoRoot(), abs).split(path.sep).join("/");
}

export async function currentBranch(): Promise<string> {
  return (await gitOrThrow(["rev-parse", "--abbrev-ref", "HEAD"], "read current branch")).trim();
}

export async function createWorkBranch(name: string): Promise<{ branch: string; from: string }> {
  const from = await currentBranch();
  // -b fails if the branch already exists, keeping work branches isolated.
  await gitOrThrow(["checkout", "-b", name], `create work branch ${name}`);
  return { branch: name, from };
}

export async function writeFile(p: string, content: string): Promise<void> {
  if (Buffer.byteLength(content, "utf8") > MAX_WRITE_BYTES) throw new Error("Refusing to write a file larger than 512KB");
  const abs = resolveInRepo(p);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, "utf8");
}

export async function deleteFile(p: string): Promise<void> {
  const abs = resolveInRepo(p);
  fs.rmSync(abs, { force: true });
}

export async function commit(message: string, paths: string[]): Promise<{ hash: string }> {
  // Stage ONLY the edited paths (this covers modifications, additions, and
  // deletions). Never `git add -A` — a stray file must not enter the commit.
  const safe = paths.map((p) => rel(resolveInRepo(p)));
  if (safe.length === 0) throw new Error("Refusing to commit with no paths");
  await gitOrThrow(["add", "--", ...safe], "stage edited paths");
  await gitOrThrow(["commit", "-m", message], "commit changes");
  const hash = (await gitOrThrow(["rev-parse", "--short", "HEAD"], "read commit hash")).trim();
  return { hash };
}

export async function runCheck(check: string) {
  return forgeRunCheck(check);
}

export async function switchBranch(branch: string): Promise<void> {
  await gitOrThrow(["checkout", branch], `switch to ${branch}`);
}

export async function discardBranch(branch: string): Promise<void> {
  const cur = await currentBranch();
  if (cur === branch) throw new Error(`Refusing to delete the currently checked-out branch (${branch})`);
  await gitOrThrow(["branch", "-D", branch], `discard work branch ${branch}`);
}

// --- Phase 5: deploy primitives ---

export async function revParse(ref: string): Promise<string> {
  return (await gitOrThrow(["rev-parse", ref], `resolve ${ref}`)).trim();
}

/** Merge a branch into the current branch (no-ff for an auditable merge commit).
 *  On any failure, abort the merge so the base is left exactly as it was. */
export async function mergeBranch(branch: string): Promise<{ ok: boolean; conflict: boolean; detail?: string }> {
  const res = await git(["merge", "--no-ff", "--no-edit", branch]);
  if (res.code === 0) return { ok: true, conflict: false };
  const conflict = /conflict/i.test(res.out);
  // Leave nothing half-merged.
  await git(["merge", "--abort"]);
  return { ok: false, conflict, detail: res.out.slice(0, 500) };
}

export async function resetHard(ref: string): Promise<void> {
  await gitOrThrow(["reset", "--hard", ref], `reset to ${ref}`);
}
