import { app } from "electron";
import { log } from "./log.js";
import { evaluateManifest, isSecureFeedUrl, type UpdateManifest } from "./updateVerify.js";

/**
 * Update architecture — the FOUNDATION, deliberately inert.
 *
 * Sable is packaged as a real desktop app, so it needs a path to receive new
 * versions. This module defines that path but ships it OFF: no automatic checks,
 * no background downloads, no self-install. Nothing here can change the running
 * application without (a) the owner explicitly enabling updates, (b) a configured
 * update feed, and (c) a cryptographic signature that verifies against a built-in
 * public key. Until all three exist, every entry point returns "disabled".
 *
 * The invariants this enforces, by construction:
 *  - Application files and user data are separate (see dataIsolation() in main).
 *    An update only ever replaces the install tree; userData is never touched.
 *  - No unsigned code is ever trusted. A manifest without a valid signature over
 *    its contents is rejected — a compromised or spoofed feed can't ship a build.
 *  - No autonomy. checkForUpdates() is READ-ONLY (reports availability); it never
 *    downloads or applies. Applying is a separate, owner-gated, not-yet-enabled
 *    step. This satisfies "do not enable autonomous self-modification or automatic
 *    updates without approval."
 *
 * When updates are enabled for real, the intended provider is electron-updater
 * (NSIS differential downloads + latest.yml) or a custom signed feed dropped into
 * the same seam. Enabling additionally requires a code-signing certificate so the
 * OS itself trusts the installer.
 */

/** Config comes from the environment/build — never hard-coded on. All optional. */
interface UpdateConfig {
  /** Master switch. Updates do nothing unless this is exactly "enabled". */
  enabled: boolean;
  /** Release channel (stable/beta). Informational until a feed exists. */
  channel: string;
  /** HTTPS URL of the signed update manifest. Absent → disabled. */
  feedUrl?: string;
  /** Base64 Ed25519 public key the manifest signature must verify against. Absent → disabled. */
  publicKey?: string;
}

function config(): UpdateConfig {
  const env = process.env;
  return {
    enabled: env.SABLE_UPDATES === "enabled",
    channel: env.SABLE_UPDATE_CHANNEL || "stable",
    feedUrl: env.SABLE_UPDATE_FEED || undefined,
    publicKey: env.SABLE_UPDATE_PUBKEY || undefined,
  };
}

export type UpdateState =
  | "disabled" // off by default, or not configured
  | "idle" // enabled + configured, no check run yet
  | "checking"
  | "up-to-date"
  | "available" // a newer signed version exists (NOT downloaded)
  | "error";

interface UpdateStatus {
  enabled: boolean;
  channel: string;
  currentVersion: string;
  feedConfigured: boolean;
  signingConfigured: boolean;
  /** Hard guarantees, always true in this foundation build. */
  autoDownload: false;
  autoInstall: false;
  state: UpdateState;
  availableVersion?: string;
  notes?: string;
  lastCheck?: number;
  lastError?: string;
}

let lastState: UpdateState = config().enabled ? "idle" : "disabled";
let lastCheck: number | undefined;
let lastError: string | undefined;
let availableVersion: string | undefined;
let availableNotes: string | undefined;

/** A safe, secret-free snapshot for diagnostics and the Settings screen. */
export function updateStatus(): UpdateStatus {
  const c = config();
  return {
    enabled: c.enabled,
    channel: c.channel,
    currentVersion: app.getVersion(),
    feedConfigured: !!c.feedUrl,
    signingConfigured: !!c.publicKey,
    autoDownload: false,
    autoInstall: false,
    state: c.enabled ? lastState : "disabled",
    availableVersion,
    notes: availableNotes,
    lastCheck,
    lastError,
  };
}

/**
 * Manual, owner-gated, READ-ONLY update check. Reports whether a newer signed
 * version exists. Never downloads, never applies. Returns a disabled status
 * unless updates are enabled AND a feed AND a signing key are all configured.
 *
 * The caller (IPC) is responsible for enforcing that the owner is authenticated
 * before invoking this — a defense-in-depth gate on top of the feature switch.
 */
export async function checkForUpdates(): Promise<UpdateStatus> {
  const c = config();
  if (!c.enabled) {
    lastState = "disabled";
    return updateStatus();
  }
  if (!c.feedUrl || !c.publicKey) {
    lastState = "disabled";
    lastError = "Updates enabled but no feed/signing key configured.";
    return updateStatus();
  }

  lastState = "checking";
  lastError = undefined;
  try {
    // Enforce HTTPS — an update manifest must never be fetched over plaintext.
    if (!isSecureFeedUrl(c.feedUrl)) throw new Error("update feed must be https");
    const res = await fetch(c.feedUrl, { redirect: "error" });
    if (!res.ok) throw new Error(`feed responded ${res.status}`);
    const manifest = (await res.json()) as UpdateManifest;

    // All trust decisions live in the pure, tested verifier. Anything not
    // explicitly trusted is refused — unsigned, wrong-key, tampered, or malformed.
    const verdict = evaluateManifest({
      manifest,
      currentVersion: app.getVersion(),
      channel: c.channel,
      publicKey: c.publicKey,
    });
    lastCheck = Date.now();

    if (!verdict.trusted) {
      // A channel mismatch is benign (not for us); anything else is a trust failure.
      if (verdict.reason.startsWith("manifest channel")) {
        lastState = "up-to-date";
        availableVersion = undefined;
        availableNotes = undefined;
        return updateStatus();
      }
      throw new Error(`refusing update: ${verdict.reason}`);
    }

    if (verdict.newer) {
      lastState = "available";
      availableVersion = verdict.version;
      availableNotes = verdict.manifest.notes;
      log("INFO", "update available (not downloaded)", { version: verdict.version, current: app.getVersion() });
    } else {
      lastState = "up-to-date";
      availableVersion = undefined;
      availableNotes = undefined;
    }
    return updateStatus();
  } catch (e) {
    lastState = "error";
    lastError = String(e instanceof Error ? e.message : e);
    log("WARN", "update check failed", lastError);
    return updateStatus();
  }
}

/**
 * Apply a downloaded update. Intentionally NOT implemented in this foundation:
 * applying requires a code-signing certificate and explicit owner approval, which
 * do not exist yet. Wiring electron-updater (or a signed installer hand-off) goes
 * here, behind the same enabled+signed+owner gate. Until then this refuses, so no
 * code path can ever mutate the installed application automatically.
 */
export async function downloadAndApply(): Promise<{ ok: false; reason: string }> {
  log("WARN", "update apply requested but not enabled");
  return {
    ok: false,
    reason: "Applying updates is not enabled. It requires a signed release and the owner's explicit approval.",
  };
}
