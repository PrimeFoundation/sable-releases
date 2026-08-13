import { describe, it, expect } from "vitest";
import { Permission } from "@sable/shared";
import { EventBus } from "../src/events/EventBus.js";
import {
  PermissionManager,
  DenyByDefaultBroker,
  type PermissionBroker,
} from "../src/permissions/PermissionManager.js";

const allow: PermissionBroker = { async request() { return true; } };

describe("PermissionManager", () => {
  it("auto-grants READ/ANALYZE and denies escalated by default", async () => {
    const pm = new PermissionManager(new EventBus(), new DenyByDefaultBroker());
    expect(await pm.check({ permission: Permission.READ, requestedBy: "t", reason: "r" })).toBe(true);
    expect(await pm.check({ permission: Permission.ANALYZE, requestedBy: "t", reason: "r" })).toBe(true);
    expect(await pm.check({ permission: Permission.EXECUTE, requestedBy: "t", reason: "r" })).toBe(false);
    expect(await pm.check({ permission: Permission.EXTERNAL_ACTION, requestedBy: "t", reason: "r" })).toBe(false);
  });

  it("consults the broker for prompt-level permissions", async () => {
    const pm = new PermissionManager(new EventBus(), allow);
    expect(await pm.check({ permission: Permission.MODIFY, requestedBy: "t", reason: "r" })).toBe(true);
  });

  it("checkAll fails fast if any capability is denied", async () => {
    const pm = new PermissionManager(new EventBus(), new DenyByDefaultBroker());
    const ok = await pm.checkAll([Permission.READ, Permission.EXECUTE], "t", "r");
    expect(ok).toBe(false);
  });

  it("emits request/decision events", async () => {
    const bus = new EventBus();
    const types: string[] = [];
    bus.onAny((e) => types.push(e.type));
    const pm = new PermissionManager(bus);
    await pm.check({ permission: Permission.READ, requestedBy: "t", reason: "r" });
    expect(types).toContain("PERMISSION_REQUESTED");
    expect(types).toContain("PERMISSION_DECIDED");
  });

  it("auto-grants MEMORY_WRITE without a broker prompt, but still audits it", async () => {
    const bus = new EventBus();
    const types: string[] = [];
    bus.onAny((e) => types.push(e.type));
    // DenyByDefault broker would reject a prompt-level permission; MEMORY_WRITE
    // must be granted anyway (autonomy) yet emit audit events (visibility).
    const pm = new PermissionManager(bus, new DenyByDefaultBroker());
    const granted = await pm.check({ permission: Permission.MEMORY_WRITE, requestedBy: "save_note", reason: "r" });
    expect(granted).toBe(true);
    expect(types).toContain("PERMISSION_REQUESTED");
    expect(types).toContain("PERMISSION_DECIDED");
  });

  it("ranks permissions by danger", () => {
    expect(PermissionManager.rank(Permission.READ)).toBeLessThan(
      PermissionManager.rank(Permission.EXTERNAL_ACTION),
    );
  });
});
