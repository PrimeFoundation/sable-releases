import crypto from "node:crypto";

/**
 * Update TRUST — the security core of the updater, kept pure and Electron-free so
 * it is exhaustively unit-testable. This module decides whether a fetched release
 * manifest may be trusted. It NEVER downloads or applies anything; it only judges.
 *
 * Threat model it defends against:
 *  - Unsigned manifest (no signature at all).
 *  - Improperly signed / wrong-key manifest (signed by a key we don't trust).
 *  - Tampered manifest (any field altered after signing — version, artifact URL,
 *    minSchema, notes, channel).
 *  - Malformed / foreign JSON.
 *  - Channel confusion (a manifest meant for a different release channel).
 *  - Downgrade / replay (an older-or-equal version presented as "new").
 *  - Plaintext transport (feed URL not https).
 *
 * Everything is fail-closed: any doubt → { trusted: false }.
 */

export interface UpdateManifest {
  version: string;
  channel?: string;
  notes?: string;
  /** Download URL of the installer/artifact (used only once apply is implemented). */
  artifactUrl?: string;
  /** Minimum data-schema version this build understands — a downgrade guard. */
  minSchema?: number;
  /** Base64 signature over the canonical manifest body (all fields except this one). */
  signature?: string;
}

export type TrustVerdict =
  | { trusted: true; newer: boolean; version: string; manifest: UpdateManifest }
  | { trusted: false; reason: string };

/**
 * The exact bytes a signature covers: the manifest minus its `signature` field,
 * serialized with keys in a stable (sorted) order so signer and verifier agree
 * regardless of JSON key ordering. Because EVERY other field is included, altering
 * any of them (version, artifactUrl, minSchema, notes, channel) invalidates the
 * signature — that is what makes tampering detectable.
 */
export function canonicalBody(m: UpdateManifest): string {
  const { signature: _sig, ...body } = m;
  const ordered: Record<string, unknown> = {};
  for (const k of Object.keys(body).sort()) {
    const v = (body as Record<string, unknown>)[k];
    if (v !== undefined) ordered[k] = v;
  }
  return JSON.stringify(ordered);
}

/**
 * Verify an Ed25519 signature over the canonical body against a base64 DER (SPKI)
 * public key. Returns false on ANY failure — bad key, bad signature, wrong type,
 * thrown error — never throws. False = do not trust.
 */
export function verifySignature(m: UpdateManifest, publicKeyB64: string): boolean {
  if (!m.signature || !publicKeyB64) return false;
  try {
    const key = crypto.createPublicKey({
      key: Buffer.from(publicKeyB64, "base64"),
      format: "der",
      type: "spki",
    });
    return crypto.verify(null, Buffer.from(canonicalBody(m)), key, Buffer.from(m.signature, "base64"));
  } catch {
    return false;
  }
}

/** Compare dotted numeric versions. >0 if a>b, <0 if a<b, 0 if equal. */
export function compareVersions(a: string, b: string): number {
  const pa = String(a).split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** An update feed must be fetched over https — never plaintext. */
export function isSecureFeedUrl(url: string): boolean {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

function isManifestShape(v: unknown): v is UpdateManifest {
  if (!v || typeof v !== "object") return false;
  const m = v as Partial<UpdateManifest>;
  return typeof m.version === "string" && m.version.length > 0;
}

/**
 * The single trust decision. Given a parsed manifest, the running version, the
 * expected channel, and the trusted public key, decide whether this manifest may
 * be acted upon and whether it represents a newer version.
 *
 * Ordered fail-closed checks — the FIRST failure wins, so a tampered manifest is
 * rejected for its broken signature, never quietly accepted:
 *   1. structural validity
 *   2. a trust anchor (public key) is configured
 *   3. a signature is present
 *   4. the signature verifies (catches wrong-key, improper, and tampered)
 *   5. the channel matches
 *   6. the version is strictly newer (downgrade/replay guard)
 */
export function evaluateManifest(input: {
  manifest: unknown;
  currentVersion: string;
  channel: string;
  publicKey?: string;
}): TrustVerdict {
  const { manifest, currentVersion, channel, publicKey } = input;

  if (!isManifestShape(manifest)) return { trusted: false, reason: "malformed manifest" };
  if (!publicKey) return { trusted: false, reason: "no trust anchor configured (missing public key)" };
  if (!manifest.signature) return { trusted: false, reason: "manifest is unsigned" };
  if (!verifySignature(manifest, publicKey)) {
    return { trusted: false, reason: "signature did not verify (untrusted key, improper, or tampered)" };
  }
  if (manifest.channel && manifest.channel !== channel) {
    return { trusted: false, reason: `manifest channel "${manifest.channel}" != "${channel}"` };
  }
  const newer = compareVersions(manifest.version, currentVersion) > 0;
  return { trusted: true, newer, version: manifest.version, manifest };
}
