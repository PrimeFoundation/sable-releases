# Sable — Update & Versioning Architecture

Status: **foundation in place, updates disabled by default.** Nothing in Sable
checks for, downloads, or applies an update on its own. This document describes
the architecture, the guarantees it enforces, and exactly what is required to
turn real updates on — deliberately gated behind the owner's approval and code
signing.

## Two independent version lines

| Line | Constant | Tracks | Changes when |
|------|----------|--------|--------------|
| **App version** | `SABLE_VERSION` (`packages/core`) + `package.json` `version` | the code / binary | a new build ships |
| **Data schema** | `SCHEMA_VERSION` (`packages/core/src/infrastructure/storage/migrations.ts`) | the on-disk shape of user data | stored data needs reshaping |

The application binary and the user's data evolve on separate clocks. A new app
can read old data (via migrations); an old app refuses to *destroy* newer data
(downgrade guard). `SableCore.versionInfo()` surfaces both, plus `dataAheadOfApp`.

## The cardinal rule: application files and user data are separate

An update replaces the **install tree** wholesale. It must never touch **user
data**. These live in completely separate locations:

- **Application files** — the install directory (`%LOCALAPPDATA%\Programs\Sable`
  or wherever the user chose), plus `resources/app.asar`. Owned by the installer;
  replaced by every update.
- **User data** — `%APPDATA%\@sable\desktop` (pinned in `electron/main.ts`,
  independent of the app name so a rename can't orphan it). Contains the owner
  **identity**, the Knowledge **Vault**, conversations, long-term/**research**
  memory, **preferences**, **backups the user saved elsewhere**, logs, and the
  self-mod ledger. **Never** deleted by an update, and (`deleteAppDataOnUninstall:
  false`) not even by an uninstall.

`electron/main.ts:dataIsolation()` verifies this invariant on **every launch**:
if userData is ever found nested inside the install tree it logs
`DATA ISOLATION VIOLATED` at ERROR level. Diagnostics reports `dataIsolation`.

## Data migrations — evolving stored data without destroying it

`runMigrations()` runs in `SableCore.init()` **before any subsystem reads the
store**. It walks an ordered ledger (`MIGRATIONS`) from the store's recorded
`meta:schemaVersion` up to `SCHEMA_VERSION`. Guarantees:

- **Ordered & idempotent** — each step applies only when `stored < step.to`.
- **Fail-closed** — if a step throws, the recorded version is *not* advanced, so
  the app retries next launch instead of committing a half-migration.
- **Never backwards** — data from a newer app is left untouched (`ahead: true`);
  the host decides whether to refuse a data-losing downgrade.
- **Additive** — migrations read old keys and write new ones; they don't blindly
  delete user data.

Adding a migration: append `{ to: N, description, run }` to `MIGRATIONS` with a
strictly increasing `to`, and bump `SCHEMA_VERSION` to `N`. Add a test.

## The update path — inert by construction

`electron/update.ts` defines the seam and ships it **off**. Three independent
switches must ALL be set before anything can happen, and even then applying is a
separate, still-unimplemented step:

1. `SABLE_UPDATES=enabled` — the master switch (absent by default).
2. `SABLE_UPDATE_FEED` — an **https** URL serving a signed release manifest.
3. `SABLE_UPDATE_PUBKEY` — the base64 Ed25519 public key the manifest signature
   must verify against.

Hard guarantees in this build:

- `checkForUpdates()` is **read-only** — it reports whether a newer *signed*
  version exists. It never downloads and never applies.
- Manifests are fetched over **https only**, and **rejected unless the signature
  verifies** against the built-in public key. A spoofed or tampered feed cannot
  ship a build.
- `autoDownload` and `autoInstall` are typed `false` and never set otherwise.
- `downloadAndApply()` deliberately **refuses** — applying requires a code-signing
  certificate and explicit owner approval, neither of which exists yet.

The owner sees status in **Settings → Diagnostics → Software & updates**, with a
manual "Check for updates" button that reports `disabled` until the switches above
are set. IPC: `sable:updateStatus` (read-only), `sable:checkForUpdates` (manual).

## What enabling real updates will require (future, owner-approved)

1. **Code-signing certificate** so Windows/SmartScreen trusts the installer, and
   so update artifacts can be signed. (Until then the installer shows the blue
   "unknown publisher" warning.)
2. **A publish target + signed manifest.** Intended provider: `electron-updater`
   (NSIS differential + `latest.yml`), or a custom signed feed dropped into the
   `update.ts` seam. `package.json` currently sets `"publish": null` so builds
   never attempt to publish; switch it to the real provider when ready.
3. **Signing key management** for the manifest (`SABLE_UPDATE_PUBKEY` embedded in
   the build; the private key kept offline, never in the repo).
4. **Owner approval UX** — surface release notes and require an explicit click to
   download and apply. No silent/background updates.

Until Marcus approves and the above is in place, Sable stays exactly as it is:
a real desktop app that does **not** modify itself.
