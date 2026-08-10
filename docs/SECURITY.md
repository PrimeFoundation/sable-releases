# Sable Security

Scope: Sable v0.x, a local-first desktop application. This documents secrets
handling, authentication, authorization, the threat model, and known limits.
Security is a **first-class architectural concern**, kept minimal but real.

## Secrets handling

- **No secrets in source or Git.** There are no hard-coded credentials, API
  keys, personal identities, or backdoors in the repository. Audited via
  `.gitignore` (ignores `.env`, `.env.*`, `secrets.json`, `**/config.local.json`,
  and all runtime data) and `.env.example` (placeholders only).
- **Model API keys** (OpenAI/Anthropic) are entered at runtime in System, held
  **in memory only**, never persisted or logged. Local Ollama needs no key.
- **Owner private key** is encrypted at rest (AES-GCM) with a PBKDF2-derived key
  from the owner credential, in the local identity record. Never in the UI,
  source, Git, or plaintext.
- **Logging** is structured and auto-redacts any field whose key matches
  `api_key|token|secret|password|authorization` (`shared/utilities/redact`).

## Authentication

- **Owner** authenticates by proving possession of the owner credential (the
  credential decrypts the owner private key). Success opens a 15-minute sliding
  session. See [OWNERSHIP.md](OWNERSHIP.md).
- Credentials require ≥ 8 characters (raise for production).
- The raw credential is never stored; only PBKDF2/AES material derived from it.

## Authorization

- **Capability permissions** (`READ / ANALYZE / CREATE / MODIFY / EXECUTE /
  EXTERNAL_ACTION`) gate every tool. `READ`/`ANALYZE` are auto-granted;
  everything more powerful is denied by default until an approval flow grants it.
  Nothing inherits unrestricted access.
- **Owner-gated operations** (memory correction, security changes, transfer,
  recovery) require an authenticated owner session. Normal chat does not.

## Threat model (v0.x)

In scope:
- Accidental secret leakage into source/Git — mitigated by the audit above.
- A developer/coding-assistant silently gaining ownership — prevented: ownership
  requires the owner key + credential, neither present in source.
- Casual/accidental memory or security changes — gated behind owner auth.

Out of scope (documented limits, see below):
- A local attacker with full disk + running-process access. The owner key is
  encrypted at rest, but on a compromised machine a resident process could
  observe data. OS-keychain hardening is the mitigation (below).
- Network MITM against cloud providers — mitigated by HTTPS + a strict CSP that
  only allows the local Ollama endpoint and the official OpenAI/Anthropic hosts.

## Known limitations / hardening roadmap

- **Owner key storage:** currently credential-encrypted in local storage. Next:
  wrap with the OS secure store (Electron `safeStorage` → Windows DPAPI / macOS
  Keychain) once core moves into the Electron main process. The `IdentityManager`
  is the single seam for this change.
- **Core runs in the renderer** in v0.1. Cloud keys and network calls should move
  to the privileged main process before heavy cloud use.
- **Signature challenges:** the owner keypair currently authenticates via
  decrypt-possession; explicit sign/verify challenges (and device attestation)
  are future work.
- **PBKDF2 iterations** (210k) and credential policy should be tuned/raised for
  production; consider Argon2 when a native module is acceptable.

## Reporting

This is pre-release software. Treat findings as high priority and file them with
the owner of the repository.
