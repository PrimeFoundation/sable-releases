/**
 * LIVE self-repair → deploy demo, driven against the real repo with the real
 * engine and real `npm test` validation. Plants an obvious bug, then:
 *   detect (self_check) → locate (parsed refs) → fix (SelfModifier, validated on
 *   an isolated branch) → deploy (Deployer, health-checked, merged to master).
 * At the end it hard-resets the repo to where it started, so nothing is left
 * behind. Run: node scripts/selfrepair-demo.mjs
 */
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdirSync, rmSync, readFileSync, existsSync } from "node:fs";
import { pathToFileURL } from "node:url";

const git = (args) => execFileSync("git", args, { cwd: process.cwd() }).toString().trim();
const gitQuiet = (args) => { try { return git(args); } catch { return ""; } };
const log = (m) => console.log(m);
const rule = () => console.log("─".repeat(64));

const SRC = "packages/core/src/demo/mathBug.ts";
const TEST = "packages/core/test/mathBug.test.ts";
const BUG = `export function sumTo(n) {
  let total = 0;
  for (let i = 1; i <= n; i++) total *= i; // BUG: should be +=
  return total;
}
`;
const FIX = `export function sumTo(n) {
  let total = 0;
  for (let i = 1; i <= n; i++) total += i;
  return total;
}
`;
const TESTSRC = `import { describe, it, expect } from "vitest";
import { sumTo } from "../src/demo/mathBug.js";
describe("mathBug demo", () => {
  it("sums 1..n", () => { expect(sumTo(5)).toBe(15); });
});
`;

// Safety: abort on a dirty tree; record the exact rollback point.
const dirty = git(["status", "--porcelain"]).split("\n").filter((l) => l && !l.startsWith("??"));
if (dirty.length) { console.error("ABORT: working tree not clean.\n" + dirty.join("\n")); process.exit(1); }
const H0 = git(["rev-parse", "HEAD"]);
const startBranch = git(["rev-parse", "--abbrev-ref", "HEAD"]);
log(`Start: ${startBranch} @ ${H0.slice(0, 8)}\n`);

try {
  // 1. Plant the bug on master.
  rule(); log("STEP 1 — plant a bug in Sable's own code");
  mkdirSync("packages/core/src/demo", { recursive: true });
  writeFileSync(SRC, BUG);
  writeFileSync(TEST, TESTSRC);
  git(["add", "--", SRC, TEST]);
  git(["commit", "-q", "-m", "demo: plant a bug (sumTo multiplies instead of adds)"]);
  log(`  Wrote ${SRC} with a deliberate bug (total *= i).`);

  // 2. Build the real engine.
  const out = "scripts/_selfrepair-engine.mjs";
  await build({ entryPoints: ["scripts/_selfrepair-entry.ts"], outfile: out, format: "esm", platform: "node", bundle: true });
  const E = await import(pathToFileURL(process.cwd() + "/" + out).href);
  const mutation = {
    currentBranch: () => E.mutate.currentBranch(),
    createWorkBranch: (n) => E.mutate.createWorkBranch(n),
    writeFile: (p, c) => E.mutate.writeFile(p, c),
    deleteFile: (p) => E.mutate.deleteFile(p),
    commit: (m, paths) => E.mutate.commit(m, paths),
    runCheck: (c) => E.mutate.runCheck(c),
    switchBranch: (b) => E.mutate.switchBranch(b),
    discardBranch: (b) => E.mutate.discardBranch(b),
    revParse: (r) => E.mutate.revParse(r),
    mergeBranch: (b) => E.mutate.mergeBranch(b),
    resetHard: (r) => E.mutate.resetHard(r),
  };
  const events = new E.EventBus();
  events.onAny((e) => { if (e.type.startsWith("SELF_MOD_") || e.type.startsWith("DEPLOY_")) log(`    · event ${e.type}`); });
  const pm = new E.PermissionManager(events, { request: async () => true });
  const sm = new E.SelfModifier(mutation, pm, events);
  const dep = new E.Deployer(mutation, pm, events);

  // 3. DETECT — run the systems check; a failing test is a detected bug.
  rule(); log("STEP 2 — detect (self_check runs the real suite)");
  const check = await E.mutate.runCheck("test");
  log(`  test check ok=${check.ok} (exit ${check.exitCode})`);
  const refs = E.primarySuspects(E.extractReferences(check.output));
  log(`  located: ${refs.slice(0, 3).map((r) => r.path + (r.line ? ":" + r.line : "")).join(", ")}`);

  // 4. FIX — apply the fix through the validated, isolated pipeline.
  rule(); log("STEP 3 — fix (SelfModifier: isolated branch → validate → commit)");
  const res = await sm.apply([{ path: SRC, kind: "modify", content: FIX }], { summary: "fix sumTo: add instead of multiply", checks: ["test"] });
  log(`  status=${res.status} branch=${res.branch} commit=${res.commit}`);
  if (res.status !== "applied") throw new Error("fix did not apply: " + res.detail);

  // 5. DEPLOY — promote the validated branch to master, health-checked.
  rule(); log("STEP 4 — deploy (Deployer: merge to master → re-validate)");
  const dres = await dep.deploy(res.branch, "master", { checks: ["test"] });
  log(`  status=${dres.status} commit=${dres.commit}`);
  log(`  ${dres.detail}`);

  // 6. Prove master now has the fix and is green.
  rule(); log("RESULT");
  const onMaster = readFileSync(SRC, "utf8").includes("+= i");
  log(`  master now contains the fix: ${onMaster}`);
  log(`  self-repair loop: detect → fix (validated) → deploy (health-checked) ✓`);
} finally {
  // Reset the repo to exactly where it started; remove any demo remnants.
  rule(); log("CLEANUP — restoring repo to its starting state");
  gitQuiet(["merge", "--abort"]);
  gitQuiet(["checkout", "-q", startBranch]);
  gitQuiet(["reset", "--hard", "-q", H0]);
  for (const b of gitQuiet(["branch", "--list", "forge/*"]).split("\n").map((s) => s.replace("*", "").trim()).filter(Boolean)) {
    gitQuiet(["branch", "-D", b]);
  }
  rmSync("scripts/_selfrepair-engine.mjs", { force: true });
  if (existsSync("packages/core/src/demo")) rmSync("packages/core/src/demo", { recursive: true, force: true });
  rmSync(TEST, { force: true });
  const after = git(["status", "--porcelain"]).split("\n").filter((l) => l && !l.startsWith("??"));
  const head = git(["rev-parse", "HEAD"]);
  log(`  back on ${git(["rev-parse", "--abbrev-ref", "HEAD"])} @ ${head.slice(0, 8)} (started ${H0.slice(0, 8)})`);
  log(`  tree clean: ${after.length === 0 ? "yes" : "NO\n" + after.join("\n")}`);
}
