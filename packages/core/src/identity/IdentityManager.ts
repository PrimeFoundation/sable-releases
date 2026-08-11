import { createId, now } from "@sable/shared";
import type { StorageAdapter } from "../infrastructure/storage/StorageAdapter.js";
import type { EventBus } from "../events/EventBus.js";
import type { Logger } from "../logging/Logger.js";
import {
  decryptWithCredential,
  encryptWithCredential,
  fingerprint,
  generateOwnerKeypair,
  generateRecoveryCode,
  newKdfParams,
  sha256Hex,
  type Encrypted,
  type KdfParams,
} from "./crypto.js";

/**
 * Roles, least to most privileged. v0.1 authenticates a single OWNER; the other
 * roles are defined so operator/guest management can be layered on without a
 * redesign. Developers are NOT a role here — writing code grants no runtime
 * authority; only the initialization ceremony establishes the Owner.
 */
export enum Role {
  GUEST = "GUEST",
  USER = "USER",
  OPERATOR = "OPERATOR",
  ADMIN = "ADMIN",
  OWNER = "OWNER",
}

export interface CreatorRecord {
  creatorId: string;
  displayName: string;
  handle?: string;
  createdAt: number;
  initialDeviceId: string;
  ownerPublicKeyFingerprint: string;
}

export interface OwnerRecord {
  ownerId: string;
  displayName: string;
  handle?: string;
  publicJwk: JsonWebKey;
  fingerprint: string;
  since: number;
}

export interface DeviceRecord {
  deviceId: string;
  name: string;
  createdAt: number;
  revoked: boolean;
}

interface AuthBlob {
  kdf: KdfParams;
  encPrivateKey: Encrypted;
}

interface RecoveryBlob {
  kdf: KdfParams;
  encPrivateKey: Encrypted;
  codeHash: string;
}

interface IdentityState {
  version: 1;
  creator: CreatorRecord;
  owner: OwnerRecord;
  devices: DeviceRecord[];
  auth: AuthBlob;
  recovery: RecoveryBlob;
}

/** Safe, secret-free view for the UI. */
export interface IdentitySummary {
  initialized: boolean;
  creator?: { displayName: string; handle?: string; createdAt: number; fingerprint: string };
  owner?: { displayName: string; handle?: string; fingerprint: string; since: number };
  device?: { name: string; deviceId: string };
  ownerVerified: boolean;
  ownerKeyProtected: boolean;
}

export interface InitializeInput {
  displayName: string;
  handle?: string;
  credential: string;
}

const STATE_KEY = "identity:state";
const SESSION_MS = 15 * 60 * 1000;

export class OwnerAuthError extends Error {
  constructor(msg = "Owner authentication required") {
    super(msg);
    this.name = "OwnerAuthError";
  }
}

/**
 * Owns Sable's provenance and authority. The Creator record is immutable under
 * normal operation; the Owner may be transferred with authentication. No
 * developer, coding assistant, or hard-coded identity can become owner — only
 * the trusted first-run ceremony establishes it.
 */
export class IdentityManager {
  private cache: IdentityState | null | undefined;
  private sessionUntil = 0;

  constructor(
    private readonly storage: StorageAdapter,
    private readonly events: EventBus,
    private readonly logger: Logger,
  ) {}

  async isInitialized(): Promise<boolean> {
    return (await this.load()) !== null;
  }

  /** First-run ceremony: establish Creator + Owner. Returns a one-time recovery code. */
  async initialize(input: InitializeInput): Promise<{ recoveryCode: string }> {
    if (await this.isInitialized()) throw new Error("Sable is already initialized");
    const displayName = input.displayName.trim();
    if (!displayName) throw new Error("A creator display name is required");
    if (!input.credential || input.credential.length < 8) {
      throw new Error("Owner credential must be at least 8 characters");
    }

    const { publicJwk, privateJwk } = await generateOwnerKeypair();
    const fp = await fingerprint(publicJwk);
    const deviceId = createId("device");

    const authKdf = newKdfParams();
    const encPrivateKey = await encryptWithCredential(privateJwk, input.credential, authKdf);

    const recoveryCode = generateRecoveryCode();
    const recKdf = newKdfParams();
    const recEnc = await encryptWithCredential(privateJwk, recoveryCode, recKdf);
    const codeHash = await sha256Hex(recoveryCode);

    const createdAt = now();
    const state: IdentityState = {
      version: 1,
      creator: {
        creatorId: createId("creator"),
        displayName,
        handle: input.handle?.trim() || undefined,
        createdAt,
        initialDeviceId: deviceId,
        ownerPublicKeyFingerprint: fp,
      },
      owner: {
        ownerId: createId("owner"),
        displayName,
        handle: input.handle?.trim() || undefined,
        publicJwk,
        fingerprint: fp,
        since: createdAt,
      },
      devices: [{ deviceId, name: "This Device", createdAt, revoked: false }],
      auth: { kdf: authKdf, encPrivateKey },
      recovery: { kdf: recKdf, encPrivateKey: recEnc, codeHash },
    };

    await this.save(state);
    this.startSession();
    this.logger.info("identity.initialized", { fingerprint: fp });
    this.events.emit("STATE_CHANGED", { identity: "initialized" });
    return { recoveryCode };
  }

  /** Verify the owner credential and open an authenticated session. */
  async verifyOwner(credential: string): Promise<boolean> {
    const state = await this.load();
    if (!state) return false;
    try {
      await decryptWithCredential(state.auth.encPrivateKey, credential, state.auth.kdf);
      this.startSession();
      this.logger.info("identity.owner_verified", {});
      return true;
    } catch {
      this.logger.warn("identity.owner_verify_failed", {});
      return false;
    }
  }

  ownerAuthenticated(): boolean {
    return Date.now() < this.sessionUntil;
  }

  /** Extend the session on privileged use, or throw if unauthenticated. */
  requireOwner(): void {
    if (!this.ownerAuthenticated()) throw new OwnerAuthError();
    this.startSession(); // sliding window
  }

  endSession(): void {
    this.sessionUntil = 0;
  }

  /** Recover using the one-time recovery code, setting a new owner credential. */
  async recover(recoveryCode: string, newCredential: string): Promise<boolean> {
    const state = await this.load();
    if (!state) return false;
    if ((await sha256Hex(recoveryCode)) !== state.recovery.codeHash) return false;
    if (newCredential.length < 8) throw new Error("New credential must be at least 8 characters");
    try {
      const privateJwk = await decryptWithCredential<JsonWebKey>(
        state.recovery.encPrivateKey,
        recoveryCode,
        state.recovery.kdf,
      );
      const authKdf = newKdfParams();
      state.auth = { kdf: authKdf, encPrivateKey: await encryptWithCredential(privateJwk, newCredential, authKdf) };
      await this.save(state);
      this.startSession();
      this.logger.info("identity.recovered", {});
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Transfer ownership to a new owner. Requires the current owner's credential;
   * the Creator record is preserved as provenance. Returns a new recovery code.
   */
  async transferOwnership(
    currentCredential: string,
    next: InitializeInput,
  ): Promise<{ recoveryCode: string } | null> {
    if (!(await this.verifyOwner(currentCredential))) return null;
    const state = (await this.load())!;
    const { publicJwk, privateJwk } = await generateOwnerKeypair();
    const fp = await fingerprint(publicJwk);
    const authKdf = newKdfParams();
    const recoveryCode = generateRecoveryCode();
    const recKdf = newKdfParams();

    state.owner = {
      ownerId: createId("owner"),
      displayName: next.displayName.trim(),
      handle: next.handle?.trim() || undefined,
      publicJwk,
      fingerprint: fp,
      since: now(),
    };
    state.auth = { kdf: authKdf, encPrivateKey: await encryptWithCredential(privateJwk, next.credential, authKdf) };
    state.recovery = {
      kdf: recKdf,
      encPrivateKey: await encryptWithCredential(privateJwk, recoveryCode, recKdf),
      codeHash: await sha256Hex(recoveryCode),
    };
    await this.save(state);
    this.logger.info("identity.ownership_transferred", { fingerprint: fp });
    return { recoveryCode };
  }

  /**
   * Export the full identity record so the owner can back it up to a file. The
   * private key inside stays AES-GCM encrypted under the credential AND the
   * recovery code — the backup carries NO plaintext secret, exactly like a
   * password-manager or crypto-wallet keystore export. Whoever holds the file
   * still needs the credential or recovery code to wield owner power.
   */
  async exportState(): Promise<IdentityState | null> {
    return await this.load();
  }

  /**
   * Restore ownership from a backup on a fresh (or wiped) install. This is the
   * disaster-recovery counterpart to {@link exportState}: it re-seats the owner
   * record but grants NO session — the owner must still verify with their
   * credential (or recover with their code) to act. To avoid silently hijacking
   * a live owner, import is refused when an owner already exists here.
   */
  async importState(raw: unknown): Promise<boolean> {
    if (await this.isInitialized()) return false;
    if (!isIdentityState(raw)) return false;
    await this.save(raw);
    this.endSession(); // restored, but not authenticated — verification still required
    this.logger.info("identity.imported", { fingerprint: raw.owner.fingerprint });
    this.events.emit("STATE_CHANGED", { identity: "imported" });
    return true;
  }

  async summary(): Promise<IdentitySummary> {
    const state = await this.load();
    if (!state) return { initialized: false, ownerVerified: false, ownerKeyProtected: false };
    const device = state.devices.find((d) => !d.revoked) ?? state.devices[0];
    return {
      initialized: true,
      creator: {
        displayName: state.creator.displayName,
        handle: state.creator.handle,
        createdAt: state.creator.createdAt,
        fingerprint: state.creator.ownerPublicKeyFingerprint,
      },
      owner: {
        displayName: state.owner.displayName,
        handle: state.owner.handle,
        fingerprint: state.owner.fingerprint,
        since: state.owner.since,
      },
      device: device ? { name: device.name, deviceId: device.deviceId } : undefined,
      ownerVerified: this.ownerAuthenticated(),
      ownerKeyProtected: true,
    };
  }

  /** The Creator's display name — the provenance answer to "who created this?". */
  async creatorName(): Promise<string | undefined> {
    return (await this.load())?.creator.displayName;
  }
  async ownerName(): Promise<string | undefined> {
    return (await this.load())?.owner.displayName;
  }

  private startSession(): void {
    this.sessionUntil = Date.now() + SESSION_MS;
  }

  private async load(): Promise<IdentityState | null> {
    if (this.cache !== undefined) return this.cache;
    this.cache = (await this.storage.get<IdentityState>(STATE_KEY)) ?? null;
    return this.cache;
  }

  private async save(state: IdentityState): Promise<void> {
    this.cache = state;
    await this.storage.set(STATE_KEY, state);
  }
}

/** Structural guard for an imported identity backup — rejects malformed/foreign JSON. */
function isIdentityState(v: unknown): v is IdentityState {
  if (!v || typeof v !== "object") return false;
  const s = v as Partial<IdentityState>;
  const enc = (e: unknown): boolean =>
    !!e && typeof e === "object" && typeof (e as Encrypted).iv === "string" && typeof (e as Encrypted).ciphertext === "string";
  return (
    s.version === 1 &&
    !!s.creator && typeof s.creator.creatorId === "string" && typeof s.creator.displayName === "string" &&
    !!s.owner && typeof s.owner.ownerId === "string" && !!s.owner.publicJwk && typeof s.owner.fingerprint === "string" &&
    Array.isArray(s.devices) &&
    !!s.auth && !!s.auth.kdf && enc(s.auth.encPrivateKey) &&
    !!s.recovery && !!s.recovery.kdf && enc(s.recovery.encPrivateKey) && typeof s.recovery.codeHash === "string"
  );
}
