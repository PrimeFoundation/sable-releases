import { describe, it, expect } from "vitest";
import { MemorySystem } from "../src/memory/MemorySystem.js";
import { MemoryStorageAdapter } from "../src/infrastructure/storage/StorageAdapter.js";
import { ProfileManager, OWNER_PROFILE_ID } from "../src/profiles/ProfileManager.js";
import { ContextManager } from "../src/context/ContextManager.js";
import { EventBus } from "../src/events/EventBus.js";
import { SableCore } from "../src/SableCore.js";
import { Role } from "../src/identity/IdentityManager.js";

describe("Memory privacy scoping", () => {
  it("keeps memory separate per profile and hides sensitive across profiles", async () => {
    const m = new MemorySystem(new MemoryStorageAdapter());
    await m.addMemory("birthday is Jan 1", { profileId: OWNER_PROFILE_ID, visibility: "public", category: "identity" });
    await m.addMemory("home address is 5 Main St", { profileId: OWNER_PROFILE_ID, visibility: "sensitive", category: "identity" });
    await m.addMemory("likes tea", { profileId: "guest1", visibility: "private", category: "preference" });

    // Each profile only sees its own store.
    expect((await m.listMemories({ profileId: "guest1" })).map((e) => e.text)).toEqual(["likes tea"]);
    expect((await m.listMemories({ profileId: OWNER_PROFILE_ID })).length).toBe(2);

    // Cross-profile: only the owner's PUBLIC memory is queryable.
    const ownerPublic = await m.listMemories({ profileId: OWNER_PROFILE_ID, visibility: "public" });
    expect(ownerPublic.map((e) => e.text)).toEqual(["birthday is Jan 1"]);
  });
});

describe("ContextManager privacy", () => {
  async function seed() {
    const m = new MemorySystem(new MemoryStorageAdapter());
    await m.addMemory("birthday is January 1", { profileId: OWNER_PROFILE_ID, visibility: "public", category: "identity" });
    await m.addMemory("home address is 5 Main Street", { profileId: OWNER_PROFILE_ID, visibility: "sensitive", category: "identity" });
    const conv = await m.create();
    return { m, convId: conv.id };
  }

  const BIO = "Marcus is the creator and principal behind Sable.";

  it("shows the owner their own sensitive memory", async () => {
    const { m, convId } = await seed();
    const ctx = new ContextManager(
      m,
      40,
      () => "Marcus",
      () => ({ id: OWNER_PROFILE_ID, displayName: "Marcus", isOwner: true }),
      () => BIO,
    );
    const req = await ctx.build(convId);
    expect(req.system).toContain("home address is 5 Main Street");
    expect(req.system).toContain("birthday is January 1");
  });

  it("hides ALL of the owner's memory from a non-owner, sharing only the public statement", async () => {
    const { m, convId } = await seed();
    const ctx = new ContextManager(
      m,
      40,
      () => "Marcus",
      () => ({ id: "guest1", displayName: "Guest", isOwner: false }),
      () => BIO,
    );
    const req = await ctx.build(convId);
    expect(req.system).toContain(BIO); // the one public statement
    expect(req.system).not.toContain("home address"); // sensitive → hidden
    expect(req.system).not.toContain("birthday is January 1"); // even other memory → hidden
    expect(req.system).toMatch(/Never reveal the owner's private or sensitive/i);
  });
});

describe("SableCore profile control", () => {
  function core() {
    return new SableCore({ storage: new MemoryStorageAdapter(), logSinks: [], autoDetectProvider: false, learn: false });
  }

  it("only the authenticated owner can add profiles and enter owner context", async () => {
    const s = core();
    await s.init();
    await s.initializeOwner({ displayName: "Marcus", credential: "strong-pass-1" }); // opens session

    const guest = await s.createProfile("Guest", true);
    expect((await s.listProfiles()).length).toBe(2);
    expect(guest.role).toBe(Role.GUEST);

    expect(await s.switchProfile(guest.id)).toBe(true);
    expect(s.getActiveProfile().id).toBe(guest.id);

    // Drop the owner session — cannot return to owner context, nor add profiles.
    s.lockOwner();
    expect(await s.switchProfile(OWNER_PROFILE_ID)).toBe(false);
    expect(s.getActiveProfile().id).toBe(guest.id);
    await expect(s.createProfile("Sneaky")).rejects.toBeTruthy();

    // Re-authenticate → owner context is reachable again.
    expect(await s.verifyOwner("strong-pass-1")).toBe(true);
    expect(await s.switchProfile(OWNER_PROFILE_ID)).toBe(true);
    expect(s.getActiveProfile().isOwner).toBe(true);
  });
});
