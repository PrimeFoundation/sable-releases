import { describe, it, expect } from "vitest";
import { SableCore } from "../src/SableCore.js";
import { MemoryStorageAdapter } from "../src/infrastructure/storage/StorageAdapter.js";
import type { SableEventType } from "@sable/shared";

function fresh() {
  return new SableCore({
    storage: new MemoryStorageAdapter(),
    logSinks: [],
    autoDetectProvider: false,
  });
}

describe("SableCore orchestration", () => {
  it("boots in demo state with the mock provider", async () => {
    const sable = fresh();
    await sable.init();
    const status = await sable.systemStatus();
    expect(status.core.online).toBe(true);
    expect(status.core.state).toBe("demo");
    expect(status.model.demo).toBe(true);
    expect(status.tools.registered).toBeGreaterThanOrEqual(1);
    expect(status.agents.registered).toBe(3);
  });

  it("runs a full turn and persists both messages", async () => {
    const sable = fresh();
    await sable.init();
    const conv = await sable.createConversation();
    const reply = await sable.sendMessage(conv.id, "hello sable");
    expect(reply.role).toBe("assistant");
    expect(reply.content.length).toBeGreaterThan(0);
    expect(reply.metadata?.demo).toBe(true);

    const messages = await sable.getMessages(conv.id);
    expect(messages.length).toBe(2);
    expect(messages[0]?.role).toBe("user");
    expect(messages[1]?.role).toBe("assistant");
  });

  it("runs data-schema migrations on init and stamps the version", async () => {
    const storage = new MemoryStorageAdapter();
    const sable = new SableCore({ storage, logSinks: [], autoDetectProvider: false });
    await sable.init();
    const v = sable.versionInfo();
    expect(v.schema).toBeGreaterThanOrEqual(1);
    expect(v.dataAheadOfApp).toBe(false);
    // The runner stamped the store so the next launch is a no-op.
    expect(await storage.get("meta:schemaVersion")).toBe(v.schema);
  });

  it("exports a full backup and restores it onto a fresh install", async () => {
    // Owner + some data on machine A.
    const a = fresh();
    await a.init();
    await a.initializeOwner({ displayName: "Marcus", credential: "correct-horse-battery" });
    const conv = await a.createConversation();
    await a.sendMessage(conv.id, "remember this");

    const bundle = await a.exportBackup();
    expect(bundle.format).toBe("sable-full-backup");
    expect(bundle.keyCount).toBeGreaterThan(0);
    expect(bundle.ownerFingerprint).toBeTruthy();
    // The backup must NOT contain a plaintext private key — encrypted keystore only.
    expect(JSON.stringify(bundle)).not.toMatch(/"privateKey"\s*:\s*"[0-9a-f]{16,}"/i);

    // Fresh machine B restores it.
    const b = fresh();
    await b.init();
    expect(await b.isInitialized()).toBe(false);
    const res = await b.importBackup(bundle);
    expect(res.ok).toBe(true);
    expect(await b.isInitialized()).toBe(true);

    // Restoring onto an install that already has an owner is refused.
    const again = await b.importBackup(bundle);
    expect(again.ok).toBe(false);
    expect(again.reason).toMatch(/already exists/i);

    // Junk is rejected structurally.
    const junk = await fresh().importBackup({ format: "nope" });
    expect(junk.ok).toBe(false);
  });

  it("emits the expected event sequence for a turn", async () => {
    const sable = fresh();
    await sable.init();
    const seen: SableEventType[] = [];
    sable.events.onAny((e) => seen.push(e.type));
    const conv = await sable.createConversation();
    await sable.sendMessage(conv.id, "what is your status?");
    expect(seen).toContain("USER_MESSAGE");
    expect(seen).toContain("MODEL_REQUEST");
    expect(seen).toContain("MODEL_RESPONSE");
    expect(seen).toContain("AGENT_STARTED");
    expect(seen).toContain("AGENT_COMPLETED");
    // Tool invocation is now model-driven (see toolcalling.test.ts); the demo
    // provider answers directly, so no tool events are expected here.
  });

  it("stays alive and returns a graceful error when the provider fails", async () => {
    const sable = fresh();
    await sable.init();
    // Switch to a real provider with no key → provider throws internally.
    sable.setProvider("openai");
    const conv = await sable.createConversation();
    const reply = await sable.sendMessage(conv.id, "hello");
    expect(reply.metadata?.error).toBe(true);
    expect(reply.content).toMatch(/still running/i); // friendly, categorized, no stack trace
    expect(reply.metadata?.errorCategory).toBeTruthy();
    // Core is still responsive afterward.
    const status = await sable.systemStatus();
    expect(status.core.online).toBe(true);
    expect(status.core.state).toBe("offline");
  });

  it("switches back to demo cleanly", async () => {
    const sable = fresh();
    await sable.init();
    sable.setProvider("openai");
    sable.setProvider("mock");
    const status = await sable.systemStatus();
    expect(status.core.state).toBe("demo");
  });
});

describe("SableCore lifecycle (Stage 23)", () => {
  it("init() is idempotent — a second call is a no-op (StrictMode-safe)", async () => {
    const sable = fresh();
    await sable.init();
    // A second init must not re-register tools (which throws on duplicates) or
    // rebuild subsystems. It should simply return.
    await expect(sable.init()).resolves.toBeUndefined();
    const status = await sable.systemStatus();
    expect(status.core.online).toBe(true);
  });

  it("reports subsystem health, not in safe mode by default", async () => {
    const sable = fresh();
    await sable.init();
    const h = sable.healthSnapshot();
    expect(h.safeMode).toBe(false);
    expect(h.subsystems.core?.status).toBe("healthy");
    expect(h.subsystems.memory?.status).toBe("healthy");
    // No embedder in this test harness → vault/embeddings degrade, not crash.
    expect(h.subsystems.embeddings?.status).toBe("unavailable");
    expect(h.subsystems.knowledgeVault?.status).toBe("unavailable");
  });

  it("safe mode skips risky subsystems and is reported", async () => {
    const sable = new SableCore({ storage: new MemoryStorageAdapter(), logSinks: [], autoDetectProvider: false, safeMode: true });
    await sable.init();
    expect(sable.healthSnapshot().safeMode).toBe(true);
    // Autonomous research must not be enabled even if a prior pref had it on.
    expect(sable.autonomousResearchStatus()?.enabled ?? false).toBe(false);
  });

  it("shutdown is clean and idempotent", () => {
    const sable = fresh();
    // Shutdown before init, and twice, must never throw.
    expect(() => {
      sable.shutdown();
      sable.shutdown();
    }).not.toThrow();
  });
});
