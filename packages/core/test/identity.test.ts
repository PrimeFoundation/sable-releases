import { describe, it, expect } from "vitest";
import { IdentityManager } from "../src/identity/IdentityManager.js";
import { MemoryStorageAdapter } from "../src/infrastructure/storage/StorageAdapter.js";
import { EventBus } from "../src/events/EventBus.js";
import { Logger } from "../src/logging/Logger.js";
import {
  encryptWithCredential,
  decryptWithCredential,
  newKdfParams,
  fingerprint,
  generateOwnerKeypair,
} from "../src/identity/crypto.js";

function mgr() {
  return new IdentityManager(new MemoryStorageAdapter(), new EventBus(), new Logger([]));
}

describe("identity crypto", () => {
  it("encrypts and decrypts only with the right credential", async () => {
    const kdf = newKdfParams(10_000);
    const blob = await encryptWithCredential({ secret: 42 }, "hunter2000", kdf);
    const ok = await decryptWithCredential<{ secret: number }>(blob, "hunter2000", kdf);
    expect(ok.secret).toBe(42);
    await expect(decryptWithCredential(blob, "wrong-pass", kdf)).rejects.toBeTruthy();
  });

  it("produces a stable fingerprint for a public key", async () => {
    const { publicJwk } = await generateOwnerKeypair();
    const a = await fingerprint(publicJwk);
    const b = await fingerprint(publicJwk);
    expect(a).toBe(b);
    expect(a.length).toBeGreaterThan(8);
  });
});

describe("IdentityManager", () => {
  it("starts uninitialized", async () => {
    expect(await mgr().isInitialized()).toBe(false);
  });

  it("runs the ceremony, records creator+owner, and opens a session", async () => {
    const m = mgr();
    const { recoveryCode } = await m.initialize({ displayName: "Marcus", credential: "strong-pass-1" });
    expect(recoveryCode).toMatch(/[A-Z0-9-]+/);
    expect(await m.isInitialized()).toBe(true);
    expect(m.ownerAuthenticated()).toBe(true);

    const sum = await m.summary();
    expect(sum.creator?.displayName).toBe("Marcus");
    expect(sum.owner?.displayName).toBe("Marcus");
    expect(sum.ownerKeyProtected).toBe(true);
    expect(await m.creatorName()).toBe("Marcus");
  });

  it("rejects a weak credential and double-initialization", async () => {
    const m = mgr();
    await expect(m.initialize({ displayName: "X", credential: "short" })).rejects.toBeTruthy();
    await m.initialize({ displayName: "X", credential: "long-enough" });
    await expect(m.initialize({ displayName: "Y", credential: "long-enough" })).rejects.toBeTruthy();
  });

  it("verifies the owner only with the correct credential", async () => {
    const m = mgr();
    await m.initialize({ displayName: "Marcus", credential: "strong-pass-1" });
    m.endSession();
    expect(m.ownerAuthenticated()).toBe(false);
    expect(await m.verifyOwner("wrong")).toBe(false);
    expect(await m.verifyOwner("strong-pass-1")).toBe(true);
    expect(m.ownerAuthenticated()).toBe(true);
  });

  it("recovers with the recovery code and sets a new credential", async () => {
    const m = mgr();
    const { recoveryCode } = await m.initialize({ displayName: "Marcus", credential: "old-pass-123" });
    m.endSession();
    expect(await m.recover("WRONG-CODE-XXXX", "new-pass-123")).toBe(false);
    expect(await m.recover(recoveryCode, "new-pass-123")).toBe(true);
    m.endSession();
    expect(await m.verifyOwner("old-pass-123")).toBe(false);
    expect(await m.verifyOwner("new-pass-123")).toBe(true);
  });

  it("transfers ownership only with the current credential, preserving the creator", async () => {
    const m = mgr();
    await m.initialize({ displayName: "Marcus", credential: "owner-pass-1" });
    expect(await m.transferOwnership("wrong", { displayName: "Nova", credential: "nova-pass-1" })).toBe(null);
    const res = await m.transferOwnership("owner-pass-1", { displayName: "Nova", credential: "nova-pass-1" });
    expect(res?.recoveryCode).toBeTruthy();

    const sum = await m.summary();
    expect(sum.creator?.displayName).toBe("Marcus"); // provenance preserved
    expect(sum.owner?.displayName).toBe("Nova"); // owner changed
    m.endSession();
    expect(await m.verifyOwner("nova-pass-1")).toBe(true);
  });
});
