# Sable Ownership

**Sable belongs to its owner, not to the AI or the developer used to build it.**

This document explains who owns what, how owner authentication works, how
developer access differs, and how ownership can be transferred.

## Creator vs Owner

Sable distinguishes two related-but-distinct identities, both established at the
**first-run initialization ceremony** — never hard-coded in source.

- **Creator** — the identity that originally initialized this Sable
  installation. Immutable under normal operation; kept as provenance. Answers
  *"who created this installation?"*.
- **Owner** — the identity currently holding authoritative control. Initially
  `Owner = Creator`. May be transferred via an authenticated process. Answers
  *"who currently controls this installation?"*.

Both are stored in the encrypted identity record on the device, not in code, not
in Git, not in plaintext config.

## Roles

Least to most privileged: `GUEST → USER → OPERATOR → ADMIN → OWNER`
(`packages/core/src/identity/IdentityManager.ts`). v0.1 authenticates a single
**OWNER**; the other roles are defined so operator/guest management can be added
without a redesign.

**A developer is not a role.** Writing or running Sable's code grants zero
runtime authority. Only the initialization ceremony (or an authenticated
recovery/transfer) establishes the Owner.

## The cryptographic owner identity

At initialization Sable generates an **ECDSA P-256 keypair**:

- The **public key** (and a short fingerprint) is the owner's identity — safe to
  display in System → Identity.
- The **private key** is the secret. It is encrypted at rest with an AES-GCM key
  derived (PBKDF2, 210k iterations) from the owner's credential, and stored only
  in the local identity record. It is **never** shown in the UI, written to
  source, committed to Git, or stored in plaintext.

"Verifying the owner" means proving you can decrypt the private key with the
credential. The raw credential is never stored — only material derived from it.

## Owner authentication (sessions)

Privileged actions require an authenticated owner **session**:

- Unlock in **System → Identity** by entering the owner credential.
- A successful unlock opens a 15-minute sliding session.
- Owner-gated actions include: memory correction (`/admin …`), security changes,
  ownership transfer, recovery, and (future) powerful tool/agent permissions,
  high-autonomy modes, device registration, and system reset.
- **Normal conversation never requires owner authentication.**

## Recovery

At initialization Sable shows a **one-time recovery code**. It is the only way
to regain owner control if the credential is lost. Sable stores only a hash of
it plus a recovery-encrypted copy of the private key, so it cannot display the
code again and cannot recover it for you. `recover(code, newCredential)` sets a
new credential. There is **no developer backdoor, master key, or bypass.**

## Ownership transfer

`transferOwnership(currentCredential, newOwner)` requires the current owner's
credential, generates a fresh keypair for the new owner, and issues a new
recovery code. The **Creator record is preserved** as provenance. There is no
unauthenticated "delete owner / create owner" shortcut.

## Developer independence

Another developer (or another coding assistant — Claude Code, Codex, a human)
can take the repository and continue development without inheriting ownership.
They can build, test, run, and modify Sable, but they do **not** become Owner and
cannot silently promote themselves — the owner key and credential are required,
and neither exists in the source they receive. See
[DEVELOPER_HANDOFF.md](DEVELOPER_HANDOFF.md).

## Future: control plane

The current design is local-first and needs no server. The identity abstraction
is shaped so a future **Sable Control Plane** (device registration/revocation,
owner auth, session and permission management, credential rotation) can be added
without changing the core ownership model.
