/**
 * Minimal, dependency-free cryptography for Sable's owner identity, built on the
 * platform WebCrypto (available in the browser, Electron renderer, and Node 20+).
 *
 * Design (minimum secure foundation, per the ownership directive):
 * - The owner is represented by an ECDSA P-256 keypair. The PUBLIC key (and its
 *   fingerprint) is Sable's owner identity; the PRIVATE key is the secret.
 * - The private key is never stored in plaintext. It is encrypted at rest with
 *   an AES-GCM key derived (PBKDF2) from the owner's credential. Proving you can
 *   decrypt it proves possession of the credential.
 * - Nothing here is ever written to source or Git; secrets live only in the
 *   local encrypted store and are entered by the owner at runtime.
 */

const subtle = (): SubtleCrypto => {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (!c?.subtle) throw new Error("WebCrypto is unavailable in this environment");
  return c.subtle;
};

const b64 = {
  encode(bytes: ArrayBuffer | Uint8Array): string {
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let s = "";
    for (const byte of arr) s += String.fromCharCode(byte);
    return btoaSafe(s);
  },
  decode(str: string): Uint8Array {
    const s = atobSafe(str);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  },
};

function btoaSafe(s: string): string {
  if (typeof btoa === "function") return btoa(s);
  return Buffer.from(s, "binary").toString("base64");
}
function atobSafe(s: string): string {
  if (typeof atob === "function") return atob(s);
  return Buffer.from(s, "base64").toString("binary");
}

export function randomBytes(n: number): Uint8Array {
  const arr = new Uint8Array(n);
  (globalThis.crypto as Crypto).getRandomValues(arr);
  return arr;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

export async function sha256Hex(input: string): Promise<string> {
  const digest = await subtle().digest("SHA-256", enc.encode(input));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export interface KeyPairJwk {
  publicJwk: JsonWebKey;
  privateJwk: JsonWebKey;
}

export async function generateOwnerKeypair(): Promise<KeyPairJwk> {
  const pair = await subtle().generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  const publicJwk = await subtle().exportKey("jwk", pair.publicKey);
  const privateJwk = await subtle().exportKey("jwk", pair.privateKey);
  return { publicJwk, privateJwk };
}

/** Short, human-comparable fingerprint of a public key (safe to display). */
export async function fingerprint(publicJwk: JsonWebKey): Promise<string> {
  const canonical = JSON.stringify({ kty: publicJwk.kty, crv: publicJwk.crv, x: publicJwk.x, y: publicJwk.y });
  const hex = await sha256Hex(canonical);
  return hex
    .slice(0, 16)
    .toUpperCase()
    .replace(/(.{4})(?=.)/g, "$1-");
}

export interface Encrypted {
  ciphertext: string;
  iv: string;
}

async function deriveAesKey(credential: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await subtle().importKey("raw", enc.encode(credential), "PBKDF2", false, ["deriveKey"]);
  return subtle().deriveKey(
    { name: "PBKDF2", salt: salt as unknown as BufferSource, iterations, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export interface KdfParams {
  salt: string;
  iterations: number;
}

export function newKdfParams(iterations = 210_000): KdfParams {
  return { salt: b64.encode(randomBytes(16)), iterations };
}

/** Encrypt a JSON-serializable value with a credential + KDF params. */
export async function encryptWithCredential(
  value: unknown,
  credential: string,
  kdf: KdfParams,
): Promise<Encrypted> {
  const key = await deriveAesKey(credential, b64.decode(kdf.salt), kdf.iterations);
  const iv = randomBytes(12);
  const ct = await subtle().encrypt(
    { name: "AES-GCM", iv: iv as unknown as BufferSource },
    key,
    enc.encode(JSON.stringify(value)),
  );
  return { ciphertext: b64.encode(ct), iv: b64.encode(iv) };
}

/** Decrypt; throws if the credential is wrong (AES-GCM auth tag fails). */
export async function decryptWithCredential<T>(
  data: Encrypted,
  credential: string,
  kdf: KdfParams,
): Promise<T> {
  const key = await deriveAesKey(credential, b64.decode(kdf.salt), kdf.iterations);
  const pt = await subtle().decrypt(
    { name: "AES-GCM", iv: b64.decode(data.iv) as unknown as BufferSource },
    key,
    b64.decode(data.ciphertext) as unknown as BufferSource,
  );
  return JSON.parse(dec.decode(pt)) as T;
}

/** A grouped, human-writable recovery code (never stored in plaintext). */
export function generateRecoveryCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no ambiguous chars
  const bytes = randomBytes(20);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += alphabet[bytes[i]! % alphabet.length];
    if ((i + 1) % 5 === 0 && i < bytes.length - 1) out += "-";
  }
  return out;
}
