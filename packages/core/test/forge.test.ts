import { describe, it, expect } from "vitest";
import { Permission } from "@sable/shared";
import {
  InspectProjectTool,
  SearchCodeTool,
  ReadSourceTool,
  InspectHistoryTool,
  ReadDiffTool,
  RunCheckTool,
  SelfCheckTool,
} from "../src/forge/tools.js";
import type { ForgeProvider } from "../src/forge/Forge.js";
import { ToolRegistry } from "../src/tools/ToolRegistry.js";
import { EventBus } from "../src/events/EventBus.js";
import { PermissionManager, DenyByDefaultBroker } from "../src/permissions/PermissionManager.js";
import { AgentRegistry } from "../src/agents/AgentRegistry.js";
import { GeneralAgent } from "../src/agents/GeneralAgent.js";
import { ForgeAgent } from "../src/agents/ForgeAgent.js";

const forge: ForgeProvider = {
  async projectMap() {
    return {
      root: "/repo",
      languages: [{ language: "TypeScript", files: 60 }],
      packages: [{ name: "@sable/core", path: "packages/core/package.json" }],
      modules: [{ path: "packages/core", files: 40 }],
      tests: 12,
      buildScripts: ["build", "test"],
      fileCount: 80,
      summary: "Sable is a TypeScript monorepo.",
    };
  },
  async search(query) {
    return [{ path: "packages/core/src/memory/MemorySystem.ts", line: 90, text: `class MemorySystem // ${query}` }];
  },
  async readSource(path) {
    return { path, content: "export class MemorySystem {}", lines: 1, truncated: false };
  },
  async listFiles() {
    return ["packages/core/src/memory/MemorySystem.ts"];
  },
  async gitInfo() {
    return { branch: "master", commits: ["9aeea2d The Forge"], changes: [], clean: true };
  },
  async diff() {
    return { diff: "diff --git a/x b/x", truncated: false };
  },
  async runCheck(check) {
    return { check, ok: true, exitCode: 0, output: "16 passed", timedOut: false, durationMs: 42 };
  },
};

function registry(
  broker = { async request() { return true; } },
  policyOverride?: Partial<Record<Permission, "granted" | "denied" | "prompt">>,
) {
  const events = new EventBus();
  const pm = new PermissionManager(events, broker);
  if (policyOverride) pm.setPolicy(policyOverride);
  return new ToolRegistry(events, pm);
}

describe("Forge Phase 1 tools", () => {
  it("all require SELF_INSPECT", () => {
    expect(new InspectProjectTool(forge).permissions).toContain(Permission.SELF_INSPECT);
    expect(new SearchCodeTool(forge).permissions).toContain(Permission.SELF_INSPECT);
    expect(new ReadSourceTool(forge).permissions).toContain(Permission.SELF_INSPECT);
  });

  it("inspect_project returns the repo map when permitted", async () => {
    const reg = registry();
    reg.register(new InspectProjectTool(forge));
    const res = await reg.execute("inspect_project", {});
    expect(res.ok).toBe(true);
    expect((res.data as { summary: string }).summary).toMatch(/monorepo/);
  });

  it("search_code and read_source work when permitted", async () => {
    const reg = registry();
    reg.register(new SearchCodeTool(forge));
    reg.register(new ReadSourceTool(forge));
    const s = await reg.execute("search_code", { query: "MemorySystem" });
    expect(s.ok).toBe(true);
    expect((s.data as { count: number }).count).toBe(1);
    const r = await reg.execute("read_source", { path: "packages/core/src/memory/MemorySystem.ts" });
    expect(r.ok).toBe(true);
    expect((r.data as { content: string }).content).toMatch(/MemorySystem/);
  });

  it("are denied when SELF_INSPECT is gated and approval is refused (ability != authorization)", async () => {
    // Default policy auto-grants inspection; under a stricter policy the gate still bites.
    const reg = registry(new DenyByDefaultBroker(), { [Permission.SELF_INSPECT]: "prompt" });
    reg.register(new InspectProjectTool(forge));
    const res = await reg.execute("inspect_project", {});
    expect(res.ok).toBe(false);
    expect(res.error).toBe("Permission denied");
  });
});

describe("Forge Phase 2 developer-awareness tools", () => {
  it("history, diff, and run_check require SELF_INSPECT (whitelisted, non-destructive)", () => {
    expect(new InspectHistoryTool(forge).permissions).toEqual([Permission.SELF_INSPECT]);
    expect(new ReadDiffTool(forge).permissions).toEqual([Permission.SELF_INSPECT]);
    // run_check is whitelisted validation, not arbitrary execution — SELF_INSPECT only.
    expect(new RunCheckTool(forge).permissions).toEqual([Permission.SELF_INSPECT]);
  });

  it("inspect_history and read_diff return data when permitted", async () => {
    const reg = registry();
    reg.register(new InspectHistoryTool(forge));
    reg.register(new ReadDiffTool(forge));
    const h = await reg.execute("inspect_history", {});
    expect(h.ok).toBe(true);
    expect((h.data as { branch: string }).branch).toBe("master");
    const d = await reg.execute("read_diff", {});
    expect(d.ok).toBe(true);
    expect((d.data as { diff: string }).diff).toMatch(/diff --git/);
  });

  it("run_check runs a whitelisted check and reports the outcome", async () => {
    const reg = registry();
    reg.register(new RunCheckTool(forge));
    const r = await reg.execute("run_check", { check: "test" });
    expect(r.ok).toBe(true);
    expect((r.data as { check: string; ok: boolean }).check).toBe("test");
    expect((r.data as { ok: boolean }).ok).toBe(true);
  });

  it("run_check rejects a non-whitelisted check name at the schema", async () => {
    const reg = registry();
    reg.register(new RunCheckTool(forge));
    const r = await reg.execute("run_check", { check: "rm -rf" as never });
    expect(r.ok).toBe(false);
  });

  it("run_check is denied when SELF_INSPECT is gated and approval is refused", async () => {
    const reg = registry(new DenyByDefaultBroker(), { [Permission.SELF_INSPECT]: "prompt" });
    reg.register(new RunCheckTool(forge));
    const r = await reg.execute("run_check", { check: "test" });
    expect(r.ok).toBe(false);
    expect(r.error).toBe("Permission denied");
  });

  it("tools degrade gracefully when the provider lacks Phase 2 capabilities", async () => {
    const phase1Only: ForgeProvider = {
      projectMap: forge.projectMap,
      search: forge.search,
      readSource: forge.readSource,
      listFiles: forge.listFiles,
    };
    const reg = registry();
    reg.register(new InspectHistoryTool(phase1Only));
    const res = await reg.execute("inspect_history", {});
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/unavailable/);
  });
});

describe("Forge systems check (self_check)", () => {
  it("requires SELF_INSPECT (whitelisted, non-destructive validation)", () => {
    expect(new SelfCheckTool(forge).permissions).toEqual([Permission.SELF_INSPECT]);
  });

  it("reports healthy when every check passes", async () => {
    const reg = registry();
    reg.register(new SelfCheckTool(forge));
    const res = await reg.execute("self_check", { checks: ["typecheck", "test"] });
    expect(res.ok).toBe(true);
    const data = res.data as { healthy: boolean; issues: unknown[]; summary: string };
    expect(data.healthy).toBe(true);
    expect(data.issues).toHaveLength(0);
    expect(data.summary).toMatch(/healthy/i);
  });

  it("surfaces a failing check as a detected issue (a failing test is a detected bug)", async () => {
    // A forge whose "test" check fails.
    const brokenForge: ForgeProvider = {
      ...forge,
      async runCheck(check) {
        const ok = check !== "test";
        return { check, ok, exitCode: ok ? 0 : 1, output: ok ? "ok" : "FAIL: expected 2 got 3", timedOut: false, durationMs: 10 };
      },
    };
    const reg = registry();
    reg.register(new SelfCheckTool(brokenForge));
    const res = await reg.execute("self_check", { checks: ["typecheck", "test"] });
    expect(res.ok).toBe(true);
    const data = res.data as { healthy: boolean; issues: { check: string; output: string }[]; summary: string };
    expect(data.healthy).toBe(false);
    expect(data.issues).toHaveLength(1);
    expect(data.issues[0].check).toBe("test");
    expect(data.issues[0].output).toMatch(/FAIL/);
    expect(data.summary).toMatch(/FAILED/);
  });
});

describe("AgentRegistry self-engineering routing", () => {
  it("routes questions about Sable's own software to the Forge agent", () => {
    const r = new AgentRegistry();
    r.register(new GeneralAgent(), true);
    r.register(new ForgeAgent());
    expect(r.select("investigate your memory system").id).toBe("forge");
    expect(r.select("how are you built?").id).toBe("forge");
    expect(r.select("read your own source and explain your architecture").id).toBe("forge");
    expect(r.select("what's the weather").id).toBe("general");
  });
});
