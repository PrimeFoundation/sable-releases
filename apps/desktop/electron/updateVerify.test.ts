import { describe, it, expect, beforeAll } from "vitest";
import crypto from "node:crypto";
import {
  evaluateManifest,
  verifySignature,
  canonicalBody,
  compareVersions,
  isSecureFeedUrl,
  type UpdateManifest,
} from "./updateVerify.js";

/**
 * Update-integrity tests. The updater's ONE job security-wise is to refuse any
 * release it cannot cryptographically trust. These tests prove it refuses:
 * unsigned, improperly signed, wrong-key, and tampered manifests — and that it
 * only ever trusts a correctly signed, current-channel, strictly-newer release.
 */

// A trusted signer (the "release key") and an untrusted attacker key.
let trustedPub: string;
let signTrusted: (m: Omit<UpdateManifest, "signature">) => UpdateManifest;
let signWith: (priv: crypto.KeyObject, m: Omit<UpdateManifest, "signature">) => UpdateManifest;

function spkiB64(pub: crypto.KeyObject): string {
  return pub.export({ format: "der", type: "spki" }).toString("base64");
}

beforeAll(() => {
  const trusted = crypto.generateKeyPairSync("ed25519");
  trustedPub = spkiB64(trusted.publicKey);
  signWith = (priv, body) => {
    const sig = crypto.sign(null, Buffer.from(canonicalBody(body as UpdateManifest)), priv);
    return { ...body, signature: sig.toString("base64") };
  };
  signTrusted = (body) => signWith(trusted.privateKey, body);
});

const CURRENT = "0.1.0";
const CHANNEL = "stable";
function evaluate(manifest: unknown, publicKey: string | undefined = trustedPub) {
  return evaluateManifest({ manifest, currentVersion: CURRENT, channel: CHANNEL, publicKey });
}

describe("update trust — accepts only a correctly signed, newer release", () => {
  it("trusts a properly signed, newer, same-channel manifest", () => {
    const m = signTrusted({ version: "0.2.0", channel: "stable", notes: "new" });
    const v = evaluate(m);
    expect(v.trusted).toBe(true);
    if (v.trusted) {
      expect(v.newer).toBe(true);
      expect(v.version).toBe("0.2.0");
    }
  });

  it("trusts a signed current-or-older release but reports it as not newer", () => {
    const same = evaluate(signTrusted({ version: "0.1.0", channel: "stable" }));
    expect(same.trusted && same.newer).toBe(false);
    const older = evaluate(signTrusted({ version: "0.0.9", channel: "stable" }));
    expect(older.trusted && older.newer).toBe(false);
  });
});

describe("update trust — rejects untrusted releases (fail-closed)", () => {
  it("rejects an UNSIGNED manifest", () => {
    const m: UpdateManifest = { version: "9.9.9", channel: "stable" }; // no signature
    const v = evaluate(m);
    expect(v.trusted).toBe(false);
    if (!v.trusted) expect(v.reason).toMatch(/unsigned/i);
  });

  it("rejects a manifest signed by an UNTRUSTED key (wrong/attacker key)", () => {
    // Validly signed — but by the attacker, verified against the trusted key.
    const attacker = crypto.generateKeyPairSync("ed25519");
    const m = signWith(attacker.privateKey, { version: "9.9.9", channel: "stable" });
    const v = evaluate(m, trustedPub);
    expect(v.trusted).toBe(false);
    if (!v.trusted) expect(v.reason).toMatch(/signature did not verify/i);
  });

  it("rejects a manifest with a GARBAGE / improper signature", () => {
    const m: UpdateManifest = { version: "9.9.9", channel: "stable", signature: "not-a-real-signature!!" };
    const v = evaluate(m);
    expect(v.trusted).toBe(false);
    if (!v.trusted) expect(v.reason).toMatch(/signature did not verify/i);
  });

  it("rejects a TAMPERED manifest (version bumped after signing)", () => {
    const m = signTrusted({ version: "0.2.0", channel: "stable" });
    const tampered: UpdateManifest = { ...m, version: "9.9.9" }; // keep old signature
    const v = evaluate(tampered);
    expect(v.trusted).toBe(false);
    if (!v.trusted) expect(v.reason).toMatch(/signature did not verify/i);
  });

  it("rejects a TAMPERED manifest (artifact URL swapped after signing)", () => {
    const m = signTrusted({ version: "0.2.0", channel: "stable", artifactUrl: "https://sable.example/good.exe" });
    const tampered: UpdateManifest = { ...m, artifactUrl: "https://evil.example/malware.exe" };
    const v = evaluate(tampered);
    expect(v.trusted).toBe(false);
    if (!v.trusted) expect(v.reason).toMatch(/signature did not verify/i);
  });

  it("rejects a TAMPERED manifest (minSchema downgrade-guard field altered)", () => {
    const m = signTrusted({ version: "0.2.0", channel: "stable", minSchema: 5 });
    const tampered: UpdateManifest = { ...m, minSchema: 1 };
    expect(evaluate(tampered).trusted).toBe(false);
  });

  it("rejects when NO trust anchor (public key) is configured", () => {
    const m = signTrusted({ version: "0.2.0", channel: "stable" });
    // Call directly so an explicit `undefined` key isn't masked by a default param.
    const v = evaluateManifest({ manifest: m, currentVersion: CURRENT, channel: CHANNEL, publicKey: undefined });
    expect(v.trusted).toBe(false);
    if (!v.trusted) expect(v.reason).toMatch(/no trust anchor/i);
  });

  it("rejects MALFORMED / foreign JSON", () => {
    expect(evaluate({ hello: "world" }).trusted).toBe(false);
    expect(evaluate(null).trusted).toBe(false);
    expect(evaluate("just a string").trusted).toBe(false);
    expect(evaluate({ version: "" }).trusted).toBe(false);
  });

  it("rejects a validly-signed manifest for a DIFFERENT channel", () => {
    const m = signTrusted({ version: "0.2.0", channel: "beta" });
    const v = evaluate(m); // expected channel is "stable"
    expect(v.trusted).toBe(false);
    if (!v.trusted) expect(v.reason).toMatch(/channel/i);
  });

  it("channel tampering is caught by the signature, not just the channel check", () => {
    // Sign for stable, then rewrite channel to sneak past — signature breaks first.
    const m = signTrusted({ version: "0.2.0", channel: "stable" });
    const tampered: UpdateManifest = { ...m, channel: "stable-but-edited" };
    const v = evaluate(tampered);
    expect(v.trusted).toBe(false);
    if (!v.trusted) expect(v.reason).toMatch(/signature did not verify/i);
  });
});

describe("update transport + primitives", () => {
  it("only accepts https feed URLs", () => {
    expect(isSecureFeedUrl("https://sable.example/latest.json")).toBe(true);
    expect(isSecureFeedUrl("http://sable.example/latest.json")).toBe(false);
    expect(isSecureFeedUrl("ftp://sable.example/latest.json")).toBe(false);
    expect(isSecureFeedUrl("not a url")).toBe(false);
  });

  it("verifySignature never throws and returns false on bad input", () => {
    expect(verifySignature({ version: "1", signature: "x" }, "")).toBe(false);
    expect(verifySignature({ version: "1" }, trustedPub)).toBe(false); // no signature
    expect(verifySignature({ version: "1", signature: "AAAA" }, "garbage-key")).toBe(false);
  });

  it("canonicalBody is stable regardless of key order and excludes the signature", () => {
    const a = canonicalBody({ version: "1", channel: "stable", notes: "x", signature: "SIG" } as UpdateManifest);
    const b = canonicalBody({ notes: "x", signature: "DIFFERENT", channel: "stable", version: "1" } as UpdateManifest);
    expect(a).toBe(b);
    expect(a).not.toContain("SIG");
  });

  it("compareVersions orders correctly", () => {
    expect(compareVersions("0.2.0", "0.1.0")).toBeGreaterThan(0);
    expect(compareVersions("0.1.0", "0.2.0")).toBeLessThan(0);
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
    expect(compareVersions("0.10.0", "0.9.0")).toBeGreaterThan(0);
  });
});
