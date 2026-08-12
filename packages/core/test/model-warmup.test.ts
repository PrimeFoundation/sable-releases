import { describe, it, expect } from "vitest";
import { SableCore } from "../src/SableCore.js";
import { MemoryStorageAdapter } from "../src/infrastructure/storage/StorageAdapter.js";

async function fresh(): Promise<SableCore> {
  const s = new SableCore({ storage: new MemoryStorageAdapter(), logSinks: [], autoDetectProvider: false });
  await s.init();
  return s;
}

describe("Strong-model warm-up option", () => {
  it("is off by default", async () => {
    expect((await fresh()).isModelWarmupEnabled()).toBe(false);
  });

  it("the owner can flip it just by asking (voice/chat)", async () => {
    const sable = await fresh();
    const conv = await sable.createConversation();

    const on = await sable.sendMessage(conv.id, "turn on model warm-up");
    expect(on.content.toLowerCase()).toContain("warm-up is on");
    expect(sable.isModelWarmupEnabled()).toBe(true);

    const off = await sable.sendMessage(conv.id, "disable model warmup");
    expect(off.content.toLowerCase()).toContain("warm-up is off");
    expect(sable.isModelWarmupEnabled()).toBe(false);
  });

  it("persists across a restart (owner won't lose the setting)", async () => {
    const storage = new MemoryStorageAdapter();
    const a = new SableCore({ storage, logSinks: [], autoDetectProvider: false });
    await a.init();
    await a.setModelWarmup(true);
    const b = new SableCore({ storage, logSinks: [], autoDetectProvider: false });
    await b.init();
    expect(b.isModelWarmupEnabled()).toBe(true);
  });

  it("surfaces the option in Systems (so the owner doesn't forget it)", async () => {
    const snap = (await fresh()).healthSnapshot();
    expect(snap.subsystems.modelWarmup).toBeDefined();
    expect(snap.subsystems.modelWarmup!.status).toBe("off");
    expect(snap.subsystems.modelWarmup!.detail?.toLowerCase()).toContain("gpu");
  });
});
