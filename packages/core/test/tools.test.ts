import { describe, it, expect } from "vitest";
import { z } from "zod";
import { Permission } from "@sable/shared";
import { EventBus } from "../src/events/EventBus.js";
import { PermissionManager, DenyByDefaultBroker } from "../src/permissions/PermissionManager.js";
import { ToolRegistry } from "../src/tools/ToolRegistry.js";
import { SystemStatusTool } from "../src/tools/SystemStatusTool.js";
import type { Tool } from "../src/tools/Tool.js";

function makeRegistry() {
  const events = new EventBus();
  const pm = new PermissionManager(events, new DenyByDefaultBroker());
  return { events, registry: new ToolRegistry(events, pm) };
}

describe("ToolRegistry", () => {
  it("runs a READ tool and returns its data", async () => {
    const { registry } = makeRegistry();
    registry.register(new SystemStatusTool(() => ({ core: { online: true }, model: {}, system: {} })));
    const res = await registry.execute("system_status", { verbose: true });
    expect(res.ok).toBe(true);
    expect(res.data).toBeDefined();
    expect(registry.count()).toBe(1);
  });

  it("rejects invalid input via the schema", async () => {
    const { registry } = makeRegistry();
    registry.register(new SystemStatusTool(() => ({})));
    const res = await registry.execute("system_status", { verbose: "yes" });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Invalid input/);
  });

  it("blocks a tool whose permission is denied", async () => {
    const { registry } = makeRegistry();
    const dangerous: Tool<Record<string, never>> = {
      name: "danger",
      description: "needs EXECUTE",
      permissions: [Permission.EXECUTE],
      schema: z.object({}),
      async execute() {
        return { ok: true, data: "ran" };
      },
    };
    registry.register(dangerous);
    const res = await registry.execute("danger", {});
    expect(res.ok).toBe(false);
    expect(res.error).toBe("Permission denied");
  });

  it("reports unknown tools", async () => {
    const { registry } = makeRegistry();
    const res = await registry.execute("nope", {});
    expect(res.ok).toBe(false);
  });
});
