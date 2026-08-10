import { describe, it, expect } from "vitest";
import { EventBus } from "../src/events/EventBus.js";
import { PermissionManager, DenyByDefaultBroker } from "../src/permissions/PermissionManager.js";
import { Deployer } from "../src/forge/Deployer.js";
import type { MutationProvider } from "../src/forge/MutationProvider.js";
import type { CheckName } from "../src/forge/Forge.js";

function mockDeploy(opts?: { conflict?: boolean; failCheck?: CheckName }) {
  const log: string[] = [];
  let branch = "master";
  let head = "base0000";
  const provider: MutationProvider = {
    async currentBranch() {
      return branch;
    },
    async createWorkBranch(name) {
      return { branch: name, from: branch };
    },
    async writeFile() {},
    async deleteFile() {},
    async commit() {
      return { hash: "c0" };
    },
    async runCheck(check) {
      log.push(`check:${check}`);
      const ok = opts?.failCheck !== check;
      return { check, ok, exitCode: ok ? 0 : 1, output: ok ? "ok" : "boom", timedOut: false, durationMs: 1 };
    },
    async switchBranch(b) {
      branch = b;
      log.push(`switch:${b}`);
    },
    async discardBranch(b) {
      log.push(`discard:${b}`);
    },
    async revParse() {
      return head;
    },
    async mergeBranch(b) {
      log.push(`merge:${b}`);
      if (opts?.conflict) return { ok: false, conflict: true, detail: "conflict" };
      head = "merged11";
      return { ok: true, conflict: false };
    },
    async resetHard(ref) {
      head = ref;
      log.push(`reset:${ref}`);
    },
  };
  return { provider, log };
}

function deployer(mutation: MutationProvider, broker = { async request() { return true; } }) {
  const events = new EventBus();
  const seen: string[] = [];
  events.onAny((e) => seen.push(e.type));
  const pm = new PermissionManager(events, broker);
  return { d: new Deployer(mutation, pm, events), seen };
}

describe("Deployer (Phase 5)", () => {
  it("open-tier deploy: merges, validates, cleans up the branch, reports deployed", async () => {
    const m = mockDeploy();
    const { d, seen } = deployer(m.provider);
    const res = await d.deploy("forge/fix", "master", { requiresApproval: false });
    expect(res.status).toBe("deployed");
    expect(res.commit).toBe("merged11");
    expect(m.log).toEqual(["switch:master", "merge:forge/fix", "check:typecheck", "check:test", "discard:forge/fix"]);
    expect(seen).toContain("DEPLOY_APPLIED");
  });

  it("rolls the base back exactly when post-merge validation fails", async () => {
    const m = mockDeploy({ failCheck: "test" });
    const { d, seen } = deployer(m.provider);
    const res = await d.deploy("forge/fix", "master", {});
    expect(res.status).toBe("rolled-back");
    expect(res.failedCheck).toBe("test");
    expect(m.log).toContain("reset:base0000"); // reset to the recorded pre-merge HEAD
    expect(m.log).not.toContain("discard:forge/fix"); // branch kept for inspection
    expect(seen).toContain("DEPLOY_ROLLED_BACK");
  });

  it("a merge conflict aborts and leaves the base untouched", async () => {
    const m = mockDeploy({ conflict: true });
    const { d } = deployer(m.provider);
    const res = await d.deploy("forge/fix", "master", {});
    expect(res.status).toBe("failed");
    expect(res.detail).toMatch(/conflict/i);
    expect(m.log).not.toContain("check:typecheck"); // never validated
    expect(m.log).not.toContain("reset:base0000"); // nothing to undo
  });

  it("a protected deploy requires owner approval", async () => {
    const m = mockDeploy();
    const { d, seen } = deployer(m.provider, new DenyByDefaultBroker());
    const res = await d.deploy("forge/fix", "master", { requiresApproval: true });
    expect(res.status).toBe("rejected");
    expect(m.log).toEqual([]); // nothing merged
    expect(seen).toContain("DEPLOY_REJECTED");
  });

  it("open-tier deploy never prompts", async () => {
    const m = mockDeploy();
    let asked = 0;
    const { d } = deployer(m.provider, { async request() { asked++; return true; } });
    await d.deploy("forge/fix", "master", { requiresApproval: false });
    expect(asked).toBe(0);
  });

  it("reports blocked when the backend can't deploy", async () => {
    const m = mockDeploy();
    // Strip the deploy-capable methods.
    const limited: MutationProvider = { ...m.provider, mergeBranch: undefined, revParse: undefined, resetHard: undefined };
    const { d } = deployer(limited);
    expect(d.available).toBe(false);
    const res = await d.deploy("forge/fix", "master", {});
    expect(res.status).toBe("blocked");
  });
});
