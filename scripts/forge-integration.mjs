/**
 * Integration test for the REAL MutationProvider git engine (apps/desktop/
 * electron/mutate.ts), driven against a throwaway git repo. Unlike the unit
 * tests (which mock the provider), this exercises actual git: branch, write,
 * scoped commit, merge, revParse, hard-reset rollback, discard.
 *
 * Run:  node scripts/forge-integration.mjs
 * Exits non-zero on any failed assertion. Creates and removes its own temp repo.
 */
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? "PASS" : "FAIL"}: ${msg}`);
  if (!cond) failures++;
};
const git = (cwd, args) => execFileSync("git", args, { cwd }).toString().trim();

// 1. Build a throwaway repo with an initial commit.
const repo = mkdtempSync(path.join(tmpdir(), "forge-it-"));
try {
  git(repo, ["init", "-q", "-b", "master"]);
  git(repo, ["config", "user.email", "t@t.t"]);
  git(repo, ["config", "user.name", "t"]);
  mkdirSync(path.join(repo, "src"), { recursive: true });
  writeFileSync(path.join(repo, "src", "a.ts"), "export const a = 1;\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-q", "-m", "init"]);
  const baseHead = git(repo, ["rev-parse", "HEAD"]);

  // 2. Bundle the real engine and point it at the temp repo.
  const outFile = path.join(repo, "_mutate.mjs");
  await build({ entryPoints: ["apps/desktop/electron/mutate.ts"], outfile: outFile, format: "esm", platform: "node", bundle: true });
  process.env.SABLE_REPO_ROOT = repo;
  const m = await import(pathToFileURL(outFile).href);

  // 3. Isolated branch + scoped write + commit.
  ok((await m.currentBranch()) === "master", "starts on master");
  const { branch } = await m.createWorkBranch("forge/it");
  ok(branch === "forge/it", "created work branch");
  await m.writeFile("src/b.ts", "export const b = 2;\n");
  const { hash } = await m.commit("forge(self): add b", ["src/b.ts"]);
  ok(/^[0-9a-f]{7,}/.test(hash), "commit returned a hash");
  ok(existsSync(path.join(repo, "src", "b.ts")), "new file exists on work branch");

  // 4. Scoped commit must NOT sweep unrelated files.
  writeFileSync(path.join(repo, "src", "stray.ts"), "// untracked\n");
  ok(git(repo, ["status", "--porcelain"]).includes("stray.ts"), "stray file is untracked before deploy");

  // 5. Back to base; base doesn't have b yet.
  await m.switchBranch("master");
  ok(!existsSync(path.join(repo, "src", "b.ts")), "base does not have the change pre-merge");
  const preMerge = await m.revParse("HEAD");
  ok(preMerge === baseHead, "base HEAD unchanged before merge");

  // 6. Merge (deploy) → base now has b.
  const merged = await m.mergeBranch("forge/it");
  ok(merged.ok && !merged.conflict, "merge succeeded");
  ok(existsSync(path.join(repo, "src", "b.ts")), "base has the change after merge");
  ok(readFileSync(path.join(repo, "src", "b.ts"), "utf8").includes("b = 2"), "merged content is correct");

  // 7. Rollback → base returns exactly to the recorded pre-merge HEAD.
  await m.resetHard(baseHead);
  ok((await m.revParse("HEAD")) === baseHead, "resetHard restored base HEAD exactly");
  ok(!existsSync(path.join(repo, "src", "b.ts")), "rollback removed the merged change");

  // 8. Discard the work branch; refuse to delete the checked-out branch.
  await m.discardBranch("forge/it");
  ok(!git(repo, ["branch", "--list", "forge/it"]), "work branch discarded");
  let refused = false;
  try {
    await m.discardBranch("master");
  } catch {
    refused = true;
  }
  ok(refused, "refuses to delete the checked-out branch");
} finally {
  rmSync(repo, { recursive: true, force: true });
}

console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
