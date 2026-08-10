import { describe, it, expect } from "vitest";
import { Permission } from "@sable/shared";
import { EventBus } from "../src/events/EventBus.js";
import { PermissionManager, DenyByDefaultBroker } from "../src/permissions/PermissionManager.js";
import { SelfModifier, type SelfEdit, type SelfModifyProvider } from "../src/forge/SelfModifier.js";
import { SelfModifyTool } from "../src/forge/selfModifyTool.js";
import { ToolRegistry } from "../src/tools/ToolRegistry.js";
import type { MutationProvider } from "../src/forge/MutationProvider.js";
import type { CheckName } from "../src/forge/Forge.js";

/** A mock mutation backend that records the calls made against it. */
function mockMutation(opts?: { failCheck?: CheckName; throwOnWrite?: boolean }) {
  const log: string[] = [];
  const files = new Map<string, string>();
  let branch = "master";
  const provider: MutationProvider = {
    async currentBranch() {
      return branch;
    },
    async createWorkBranch(name) {
      const from = branch;
      branch = name;
      log.push(`branch:${name}`);
      return { branch: name, from };
    },
    async writeFile(path, content) {
      if (opts?.throwOnWrite) throw new Error("disk exploded");
      files.set(path, content);
      log.push(`write:${path}`);
    },
    async deleteFile(path) {
      files.delete(path);
      log.push(`delete:${path}`);
    },
    async commit(_message: string, paths: string[]) {
      log.push(`commit:${paths.join(",")}`);
      return { hash: "abc1234" };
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
  };
  return { provider, log, get branch() { return branch; } };
}

function modifier(mutation: MutationProvider | undefined, broker = { async request() { return true; } }) {
  const events = new EventBus();
  const seen: string[] = [];
  events.onAny((e) => seen.push(e.type));
  const pm = new PermissionManager(events, broker);
  return { sm: new SelfModifier(mutation, pm, events), events, seen };
}

const OPEN_EDIT: SelfEdit[] = [{ path: "packages/core/src/agents/CodingAgent.ts", kind: "modify", content: "// improved" }];
const PROTECTED_EDIT: SelfEdit[] = [{ path: "packages/core/src/permissions/PermissionManager.ts", kind: "modify", content: "// hax" }];

describe("SelfModifier lifecycle", () => {
  it("open-tier change: no approval, validates, commits on an isolated branch, returns to base", async () => {
    const m = mockMutation();
    const { sm, seen } = modifier(m.provider);
    const res = await sm.apply(OPEN_EDIT, { summary: "improve coding agent" });
    expect(res.status).toBe("applied");
    expect(res.commit).toBe("abc1234");
    expect(res.branch).toMatch(/^forge\//);
    // isolated: branched, wrote, validated, committed, then switched back to master
    expect(m.log).toEqual([
      "branch:forge/improve-coding-agent",
      "write:packages/core/src/agents/CodingAgent.ts",
      "check:typecheck",
      "check:test",
      "commit:packages/core/src/agents/CodingAgent.ts",
      "switch:master",
    ]);
    expect(m.branch).toBe("master");
    expect(seen).toContain("SELF_MOD_PROPOSED");
    expect(seen).toContain("SELF_MOD_APPLIED");
  });

  it("failing validation auto-rolls-back and keeps nothing", async () => {
    const m = mockMutation({ failCheck: "test" });
    const { sm, seen } = modifier(m.provider);
    const res = await sm.apply(OPEN_EDIT, { summary: "risky change" });
    expect(res.status).toBe("reverted");
    expect(res.failedCheck).toBe("test");
    expect(m.log).toContain("discard:forge/risky-change");
    expect(m.log).not.toContain("commit");
    expect(m.branch).toBe("master");
    expect(seen).toContain("SELF_MOD_REVERTED");
  });

  it("protected change proceeds only with owner approval", async () => {
    const m = mockMutation();
    const { sm } = modifier(m.provider); // default broker approves
    const res = await sm.apply(PROTECTED_EDIT, { summary: "touch permissions" });
    expect(res.decision.tier).toBe("protected");
    expect(res.status).toBe("applied");
    expect(m.log.some((l) => l.startsWith("commit"))).toBe(true);
  });

  it("protected change is rejected when the owner denies approval", async () => {
    const m = mockMutation();
    const { sm, seen } = modifier(m.provider, new DenyByDefaultBroker());
    const res = await sm.apply(PROTECTED_EDIT, { summary: "touch permissions" });
    expect(res.status).toBe("rejected");
    // nothing was branched or written
    expect(m.log).toEqual([]);
    expect(seen).toContain("SELF_MOD_REJECTED");
  });

  it("open-tier change never prompts for approval", async () => {
    const m = mockMutation();
    let asked = 0;
    const { sm } = modifier(m.provider, { async request() { asked++; return true; } });
    await sm.apply(OPEN_EDIT, { summary: "open change" });
    expect(asked).toBe(0);
  });

  it("an unexpected error during apply rolls back and does not throw", async () => {
    const m = mockMutation({ throwOnWrite: true });
    const { sm } = modifier(m.provider);
    const res = await sm.apply(OPEN_EDIT, { summary: "boom" });
    expect(res.status).toBe("reverted");
    expect(m.log).toContain("discard:forge/boom");
    expect(m.branch).toBe("master");
  });

  it("reports 'blocked' when no mutation backend is present", async () => {
    const { sm } = modifier(undefined);
    expect(sm.available).toBe(false);
    const res = await sm.apply(OPEN_EDIT, { summary: "no backend" });
    expect(res.status).toBe("blocked");
  });

  it("refuses an unsafe edit path before touching anything", async () => {
    const m = mockMutation();
    const { sm } = modifier(m.provider);
    const res = await sm.apply([{ path: "../../etc/passwd", kind: "modify", content: "x" }], { summary: "escape" });
    expect(res.status).toBe("blocked");
    expect(res.detail).toMatch(/[Uu]nsafe edit path/);
    expect(m.log).toEqual([]); // nothing branched or written
  });

  it("refuses a traversal path even mixed with a valid edit", async () => {
    const m = mockMutation();
    const { sm } = modifier(m.provider);
    const res = await sm.apply(
      [
        { path: "packages/core/src/agents/GeneralAgent.ts", kind: "modify", content: "// ok" },
        { path: "packages/core/src/agents/../permissions/PermissionManager.ts", kind: "modify", content: "// sneaky" },
      ],
      { summary: "mixed" },
    );
    expect(res.status).toBe("blocked");
    expect(m.log).toEqual([]);
  });

  it("classify previews the decision without touching anything", () => {
    const m = mockMutation();
    const { sm } = modifier(m.provider);
    expect(sm.classify(OPEN_EDIT).tier).toBe("open");
    expect(sm.classify(PROTECTED_EDIT).requiresApproval).toBe(true);
    expect(m.log).toEqual([]);
  });

  it("a risk tag escalates an otherwise-open change to owner approval", async () => {
    const m = mockMutation();
    const { sm } = modifier(m.provider, new DenyByDefaultBroker());
    const res = await sm.apply(OPEN_EDIT, { summary: "adds egress", touches: ["network"] });
    expect(res.decision.tier).toBe("protected");
    expect(res.status).toBe("rejected");
  });
});

describe("self_modify tool", () => {
  it("requires SELF_MODIFY and forwards the proposal to the provider", async () => {
    const calls: unknown[] = [];
    const provider: SelfModifyProvider = {
      async apply(proposal) {
        calls.push(proposal);
        return { status: "applied", decision: { tier: "open", requiresApproval: false, requiresValidation: true, autonomousDeployAllowed: true, reasons: [], protectedHits: [] }, branch: "forge/x", commit: "abc", detail: "ok" };
      },
    };
    const tool = new SelfModifyTool(provider);
    expect(tool.permissions).toContain(Permission.SELF_MODIFY);

    const events = new EventBus();
    const pm = new PermissionManager(events, { async request() { return true; } });
    const reg = new ToolRegistry(events, pm);
    reg.register(tool);
    const res = await reg.execute("self_modify", {
      summary: "improve agent",
      edits: [{ path: "packages/core/src/agents/CodingAgent.ts", kind: "modify", content: "// x" }],
    });
    expect(res.ok).toBe(true);
    expect((res.data as { status: string }).status).toBe("applied");
    expect(calls).toHaveLength(1);
  });

  it("is denied by the registry without SELF_MODIFY approval", async () => {
    const provider: SelfModifyProvider = { async apply() { throw new Error("should not be called"); } };
    const events = new EventBus();
    const pm = new PermissionManager(events, new DenyByDefaultBroker());
    const reg = new ToolRegistry(events, pm);
    reg.register(new SelfModifyTool(provider));
    const res = await reg.execute("self_modify", { summary: "x", edits: [{ path: "a.ts", kind: "modify", content: "y" }] });
    expect(res.ok).toBe(false);
    expect(res.error).toBe("Permission denied");
  });
});
