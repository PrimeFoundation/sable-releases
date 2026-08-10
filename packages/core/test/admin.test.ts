import { describe, it, expect } from "vitest";
import { parseAdminCommand } from "../src/admin/AdminCommands.js";
import { SableCore } from "../src/SableCore.js";
import { MemoryStorageAdapter } from "../src/infrastructure/storage/StorageAdapter.js";

describe("parseAdminCommand", () => {
  it("ignores non-admin messages", () => {
    expect(parseAdminCommand("hello there").isAdmin).toBe(false);
  });
  it("parses actions without any inline key", () => {
    const c = parseAdminCommand("/admin forget my old job");
    expect(c.isAdmin).toBe(true);
    expect(c.action).toBe("forget");
    expect(c.args).toBe("my old job");
  });
  it("parses an optional category for remember", () => {
    const c = parseAdminCommand("/admin remember preference likes tea");
    expect(c.action).toBe("remember");
    expect(c.category).toBe("preference");
    expect(c.args).toBe("likes tea");
  });
});

describe("SableCore owner-gated admin commands", () => {
  async function core() {
    const s = new SableCore({
      storage: new MemoryStorageAdapter(),
      logSinks: [],
      autoDetectProvider: false,
      learn: false,
    });
    await s.init();
    return s;
  }

  it("refuses admin commands until the owner authenticates", async () => {
    const s = await core();
    await s.initializeOwner({ displayName: "Marcus", credential: "correct-horse" });
    s.lockOwner(); // drop the session the ceremony opened
    const conv = await s.createConversation();

    const blocked = await s.sendMessage(conv.id, "/admin remember identity Name is Marcus");
    expect(blocked.content).toMatch(/authentication required/i);
    expect((await s.listMemories()).length).toBe(0);
  });

  it("executes admin commands within an authenticated session", async () => {
    const s = await core();
    await s.initializeOwner({ displayName: "Marcus", credential: "correct-horse" });
    // Ceremony leaves an authenticated session open.
    const conv = await s.createConversation();

    const added = await s.sendMessage(conv.id, "/admin remember identity Name is Marcus");
    expect(added.content).toMatch(/Remembered/i);
    expect(added.metadata?.agent).toBe("admin");
    expect((await s.listMemories()).length).toBe(1);

    const forgot = await s.sendMessage(conv.id, "/admin forget Name is Marcus");
    expect(forgot.content).toMatch(/Forgotten/i);
    expect((await s.listMemories()).length).toBe(0);
  });
});
