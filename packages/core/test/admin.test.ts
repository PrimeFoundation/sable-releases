import { describe, it, expect } from "vitest";
import { parseAdminCommand, redactAdminKey } from "../src/admin/AdminCommands.js";
import { SableCore } from "../src/SableCore.js";
import { MemoryStorageAdapter } from "../src/infrastructure/storage/StorageAdapter.js";

const KEY = "sable-override";

describe("parseAdminCommand", () => {
  it("ignores non-admin messages", () => {
    expect(parseAdminCommand("hello there", KEY).isAdmin).toBe(false);
  });

  it("parses actions and validates the key", () => {
    const ok = parseAdminCommand(`/admin ${KEY} forget my old job`, KEY);
    expect(ok.isAdmin).toBe(true);
    expect(ok.keyOk).toBe(true);
    expect(ok.action).toBe("forget");
    expect(ok.args).toBe("my old job");

    const bad = parseAdminCommand("/admin wrongkey wipe memory", KEY);
    expect(bad.isAdmin).toBe(true);
    expect(bad.keyOk).toBe(false);
  });

  it("parses an optional category for remember", () => {
    const cmd = parseAdminCommand(`/admin ${KEY} remember preference likes tea`, KEY);
    expect(cmd.action).toBe("remember");
    expect(cmd.category).toBe("preference");
    expect(cmd.args).toBe("likes tea");
  });

  it("redacts the key for persistence", () => {
    expect(redactAdminKey(`/admin ${KEY} wipe memory`, KEY)).toBe("/admin •••• wipe memory");
  });
});

describe("SableCore admin commands", () => {
  function core() {
    return new SableCore({
      storage: new MemoryStorageAdapter(),
      logSinks: [],
      autoDetectProvider: false,
      learn: false,
    });
  }

  it("rejects a wrong key without changing memory", async () => {
    const sable = core();
    await sable.init();
    const conv = await sable.createConversation();
    const reply = await sable.sendMessage(conv.id, "/admin nope remember fact test");
    expect(reply.content).toMatch(/rejected/i);
    expect((await sable.listMemories()).length).toBe(0);
  });

  it("remembers and forgets via authorized commands, and never reaches the model", async () => {
    const sable = core();
    await sable.init();
    const conv = await sable.createConversation();

    const added = await sable.sendMessage(conv.id, `/admin ${KEY} remember identity Name is Marcus`);
    expect(added.content).toMatch(/Remembered/i);
    expect(added.metadata?.agent).toBe("admin");
    expect((await sable.listMemories()).length).toBe(1);

    const forgot = await sable.sendMessage(conv.id, `/admin ${KEY} forget Name is Marcus`);
    expect(forgot.content).toMatch(/Forgotten/i);
    expect((await sable.listMemories()).length).toBe(0);
  });

  it("wipes all memory on command", async () => {
    const sable = core();
    await sable.init();
    const conv = await sable.createConversation();
    await sable.sendMessage(conv.id, `/admin ${KEY} remember fact one`);
    await sable.sendMessage(conv.id, `/admin ${KEY} remember fact two`);
    const wiped = await sable.sendMessage(conv.id, `/admin ${KEY} wipe memory`);
    expect(wiped.content).toMatch(/Wiped/i);
    expect((await sable.listMemories()).length).toBe(0);
  });
});
