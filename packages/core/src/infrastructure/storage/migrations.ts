import type { StorageAdapter } from "./StorageAdapter.js";

/**
 * Data-schema versioning — the foundation that lets a NEW application version
 * evolve the shape of ALREADY-STORED user data without ever destroying it.
 *
 * The application binary and the user's data have independent version lines. The
 * app version (SABLE_VERSION) tracks the code; SCHEMA_VERSION tracks the on-disk
 * data layout. When an update ships that needs data in a new shape, it bumps
 * SCHEMA_VERSION and adds a migration here. On the next launch the runner walks
 * the ordered migrations from the store's recorded version up to the current one,
 * transforming in place. Nothing is deleted; a migration only ever reads existing
 * keys and writes new/updated ones.
 *
 * Safety rules this runner enforces:
 *  - Runs BEFORE any subsystem reads the store, so everyone sees migrated data.
 *  - Idempotent per step: a version is only applied when stored < target.
 *  - Fail-closed: if any migration throws, the recorded version is NOT advanced,
 *    so the app can retry next launch rather than half-migrating and corrupting.
 *  - Never runs "backwards": data written by a NEWER app is left untouched (the
 *    caller decides whether to refuse to launch on a downgrade).
 */

/** Current on-disk data-schema version. Bump only when adding a migration below. */
export const SCHEMA_VERSION = 1;

/** The store key that records the schema version the data was last migrated to. */
export const SCHEMA_VERSION_KEY = "meta:schemaVersion";

export interface Migration {
  /** Target version this step brings the data UP TO (from target-1). */
  to: number;
  /** Human description for logs/docs. */
  description: string;
  /** Transform the store in place. Read old keys, write new ones. Never delete user data blindly. */
  run(storage: StorageAdapter): Promise<void>;
}

/**
 * The ordered migration ledger. v1 is the baseline: all data written by 0.1.0
 * predates schema versioning and is defined to already be "v1", so there is no
 * transform — the runner simply stamps the version. Future migrations append
 * here with strictly increasing `to` values (2, 3, …).
 */
export const MIGRATIONS: Migration[] = [
  // Example of the shape future migrations take (kept as documentation, not run):
  //
  // {
  //   to: 2,
  //   description: "rename pref:theme -> pref:appearance",
  //   async run(storage) {
  //     const v = await storage.get("pref:theme");
  //     if (v !== undefined) { await storage.set("pref:appearance", v); }
  //   },
  // },
];

export interface MigrationResult {
  from: number;
  to: number;
  applied: number[];
  /** True when the stored data was written by a NEWER app than this one. */
  ahead: boolean;
}

/**
 * Bring the store up to {@link SCHEMA_VERSION}. Returns what happened. Throws only
 * if a migration step itself throws — in which case the recorded version is left
 * where it was so the app can retry (fail-closed, no half-migration committed).
 */
export async function runMigrations(
  storage: StorageAdapter,
  log?: (level: "info" | "warn", msg: string, meta?: Record<string, unknown>) => void,
  ledger: Migration[] = MIGRATIONS,
): Promise<MigrationResult> {
  // The target is the highest version any migration brings data to (or the
  // baseline SCHEMA_VERSION when the ledger is empty). Passing a custom ledger is
  // for tests; production always uses the module ledger + SCHEMA_VERSION.
  const target = ledger.length ? Math.max(SCHEMA_VERSION, ...ledger.map((m) => m.to)) : SCHEMA_VERSION;
  const stored = (await storage.get<number>(SCHEMA_VERSION_KEY)) ?? 0;

  // Data from a newer app version: do NOT touch it. The host decides policy.
  if (stored > target) {
    log?.("warn", "schema.data_from_newer_app", { stored, supported: target });
    return { from: stored, to: stored, applied: [], ahead: true };
  }

  if (stored === target) {
    return { from: stored, to: stored, applied: [], ahead: false };
  }

  const applied: number[] = [];
  const pending = ledger.filter((m) => m.to > stored && m.to <= target).sort((a, b) => a.to - b.to);
  for (const m of pending) {
    log?.("info", "schema.migrating", { to: m.to, description: m.description });
    await m.run(storage); // if this throws, we bail without stamping — retried next launch
    applied.push(m.to);
  }

  // Only stamp AFTER every pending step succeeded.
  await storage.set(SCHEMA_VERSION_KEY, target);
  log?.("info", "schema.migrated", { from: stored, to: target, applied });
  return { from: stored, to: target, applied, ahead: false };
}
