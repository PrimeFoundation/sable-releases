import { describe, it, expect } from "vitest";
import { z } from "zod";
import { ToolRegistry } from "../src/tools/ToolRegistry.js";
import { EventBus } from "../src/events/EventBus.js";
import { PermissionManager } from "../src/permissions/PermissionManager.js";
import type { Tool, ToolResult } from "../src/tools/Tool.js";

function registry(): ToolRegistry {
  const events = new EventBus();
  const perms = new PermissionManager(events, { request: async () => true });
  return new ToolRegistry(events, perms);
}

function tool(name: string, run: (i: { x: number }) => ToolResult): Tool<{ x: number }> {
  return { name, description: name, permissions: [], schema: z.object({ x: z.number() }), async execute(i) { return run(i); } };
}

describe("Tool metacognition — reliability tracking (§18)", () => {
  it("counts successes and failures per tool, worst first", async () => {
    const reg = registry();
    reg.register(tool("flaky", (i) => (i.x > 0 ? { ok: true, data: i.x } : { ok: false, error: "no" })));
    reg.register(tool("solid", (i) => ({ ok: true, data: i.x })));

    await reg.execute("flaky", { x: 1 }); // ok
    await reg.execute("flaky", { x: -1 }); // fail
    await reg.execute("flaky", { x: -1 }); // fail
    await reg.execute("solid", { x: 5 }); // ok

    const rel = reg.reliability();
    expect(rel[0]!.name).toBe("flaky"); // worst first
    expect(rel[0]!.ok).toBe(1);
    expect(rel[0]!.fail).toBe(2);
    expect(rel[0]!.failRate).toBeCloseTo(2 / 3, 5);
    expect(rel.find((r) => r.name === "solid")!.failRate).toBe(0);
  });

  it("counts a mis-shaped call (wrong tool choice) as a failure", async () => {
    const reg = registry();
    reg.register(tool("calc", (i) => ({ ok: true, data: i.x })));
    await reg.execute("calc", { x: "not a number" }); // invalid input → failed choice
    expect(reg.reliability()[0]).toMatchObject({ name: "calc", fail: 1 });
  });
});
