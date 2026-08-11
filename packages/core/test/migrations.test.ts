import { describe, it, expect } from "vitest";
import { MemoryStorageAdapter } from "../src/infrastructure/storage/StorageAdapter.js";
import {
  runMigrations,
  SCHEMA_VERSION,
  SCHEMA_VERSION_KEY,
  type Migration,
} from "../src/infrastructure/storage/migrations.js";

describe("data-schema migrations", () => {
  it("stamps a fresh/unversioned store up to the current version", async () => {
    const s = new MemoryStorageAdapter();
    const r = await runMigrations(s);
    expect(r.from).toBe(0);
    expect(r.to).toBe(SCHEMA_VERSION);
    expect(await s.get(SCHEMA_VERSION_KEY)).toBe(SCHEMA_VERSION);
  });

  it("is a no-op when already at the current version", async () => {
    const s = new MemoryStorageAdapter();
    await s.set(SCHEMA_VERSION_KEY, SCHEMA_VERSION);
    const r = await runMigrations(s);
    expect(r.applied).toEqual([]);
    expect(r.ahead).toBe(false);
  });

  it("does not touch data written by a newer app (downgrade guard)", async () => {
    const s = new MemoryStorageAdapter();
    await s.set(SCHEMA_VERSION_KEY, SCHEMA_VERSION + 5);
    await s.set("user:data", "precious");
    const r = await runMigrations(s);
    expect(r.ahead).toBe(true);
    expect(await s.get(SCHEMA_VERSION_KEY)).toBe(SCHEMA_VERSION + 5); // untouched
    expect(await s.get("user:data")).toBe("precious"); // never destroyed
  });

  it("applies ordered pending steps and transforms data in place", async () => {
    const s = new MemoryStorageAdapter();
    await s.set(SCHEMA_VERSION_KEY, 0);
    await s.set("old:key", "value");
    const order: number[] = [];
    const ledger: Migration[] = [
      { to: 2, description: "second", async run() { order.push(2); } },
      { to: 1, description: "first", async run(st) { order.push(1); await st.set("new:key", await st.get("old:key")); } },
    ];
    const r = await runMigrations(s, undefined, ledger);
    expect(order).toEqual([1, 2]); // sorted ascending despite ledger order
    expect(r.applied).toEqual([1, 2]);
    expect(await s.get(SCHEMA_VERSION_KEY)).toBe(2);
    expect(await s.get("new:key")).toBe("value");
    expect(await s.get("old:key")).toBe("value"); // original preserved, not deleted
  });

  it("fails closed: a throwing migration does not advance the recorded version", async () => {
    const s = new MemoryStorageAdapter();
    await s.set(SCHEMA_VERSION_KEY, 0);
    await s.set("user:data", "precious");
    const ledger: Migration[] = [
      { to: 1, description: "ok", async run(st) { await st.set("step1", true); } },
      { to: 2, description: "explodes", async run() { throw new Error("nope"); } },
    ];
    await expect(runMigrations(s, undefined, ledger)).rejects.toThrow("nope");
    expect(await s.get(SCHEMA_VERSION_KEY)).toBe(0); // NOT advanced — retried next launch
    expect(await s.get("user:data")).toBe("precious"); // never destroyed
    expect(await s.get("step1")).toBe(true); // partial step's write remains; re-run is idempotent
  });
});
