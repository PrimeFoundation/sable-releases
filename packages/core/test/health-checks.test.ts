import { describe, it, expect } from "vitest";
import { SableCore } from "../src/SableCore.js";
import { MemoryStorageAdapter } from "../src/infrastructure/storage/StorageAdapter.js";
import { RUNTIME_CHECKS, isRuntimeCheck } from "../src/forge/Forge.js";

function fresh() {
  return new SableCore({ storage: new MemoryStorageAdapter(), logSinks: [], autoDetectProvider: false });
}

describe("Sentinel runtime health checks (production self-monitoring)", () => {
  it("classifies runtime vs source checks", () => {
    for (const c of RUNTIME_CHECKS) expect(isRuntimeCheck(c)).toBe(true);
    expect(isRuntimeCheck("typecheck")).toBe(false);
    expect(isRuntimeCheck("test")).toBe(false);
  });

  it("all runtime checks pass on a healthy core — no source tree required", async () => {
    const sable = fresh();
    await sable.init();
    const results = await sable.healthChecks();
    expect(results.map((r) => r.check).sort()).toEqual([...RUNTIME_CHECKS].sort());
    // provider (mock is ready), storage round-trip, vault, memory — all green.
    for (const r of results) expect(r.ok).toBe(true);
  });

  it("storage check actually round-trips (leaves no probe key behind)", async () => {
    const storage = new MemoryStorageAdapter();
    const sable = new SableCore({ storage, logSinks: [], autoDetectProvider: false });
    await sable.init();
    const results = await sable.healthChecks();
    expect(results.find((r) => r.check === "storage")!.ok).toBe(true);
    // The probe key must be cleaned up.
    expect(await storage.get("meta:health:probe")).toBeUndefined();
  });
});
