import { describe, it, expect } from "vitest";
import { Permission } from "@sable/shared";
import { InspectProjectTool, SearchCodeTool, ReadSourceTool } from "../src/forge/tools.js";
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
};

function registry(broker = { async request() { return true; } }) {
  const events = new EventBus();
  const pm = new PermissionManager(events, broker);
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

  it("are denied without SELF_INSPECT approval (ability != authorization)", async () => {
    const reg = registry(new DenyByDefaultBroker());
    reg.register(new InspectProjectTool(forge));
    const res = await reg.execute("inspect_project", {});
    expect(res.ok).toBe(false);
    expect(res.error).toBe("Permission denied");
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
