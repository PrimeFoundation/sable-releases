# Building & packaging Sable (Windows)

Sable is a TypeScript monorepo; the desktop app is the `@sable/desktop` workspace
(Electron shell over `@sable/core`). This documents the **development vs production**
split and how to produce a real, installable Sable app.

## Development

```
npm run dev
```

Runs Vite's dev server + Electron with hot reload, dev tools, and verbose console
logging. This is the *development launcher* — it is NOT the Sable application. A
pinned dev Electron is not Sable; only the packaged app below is.

## Production build

Renderer + main/preload are compiled to `apps/desktop/dist` and `dist-electron`:

```
npm run build
```

The packaged app runs entirely from these compiled outputs (`app.asar/dist/index.html`),
never the dev server. `@sable/core`, `@sable/shared`, and `@huggingface/transformers`
are **bundled** into those outputs (they're devDependencies for packaging); only
`pdfjs-dist` ships as a runtime dependency.

## Packaging (electron-builder → NSIS installer)

```
npm run package          # full NSIS installer → apps/desktop/release/Sable-Setup-<version>.exe
npm run package:dir      # unpacked app only    → apps/desktop/release/win-unpacked/Sable.exe
npm run package:portable # unpacked app + identity/icon patch (no Developer Mode needed)
```

Config lives in `apps/desktop/package.json` (`build` field): appId
`ai.sable.desktop`, productName **Sable**, `executableName` **Sable**, the Sable
icon (`build/icon.ico`), Start-Menu + desktop shortcuts, a choosable install dir,
per-user install (no admin), and **`deleteAppDataOnUninstall: false`** so user data
(memory, Knowledge Vault) survives uninstall.

### App icon

`build/icon.ico` (16–256px) is generated dependency-free from the Sable mark:

```
npm run icon   # → build/icon.ico + build/icon.png
```

### ⚠️ Windows Developer Mode requirement for the full installer

`npm run package` (the NSIS installer) needs electron-builder's Windows toolchain,
whose archive contains macOS symlinks. Extracting those requires **symlink
privilege**, which on Windows means **Developer Mode** (or an elevated shell).

Without it you'll see: `Cannot create symbolic link: A required privilege is not
held by the client`.

**Fix (one-time):** Settings → System → For developers → **Developer Mode: On**.
Then `npm run package` produces the installer.

**Without Developer Mode:** `npm run package:portable` still yields a fully working
`win-unpacked/Sable.exe` with correct Sable identity + icon (the identity patch is
applied by `build/finish-win.mjs` using rcedit). Double-clicking that exe launches
Sable — no terminal, no npm, no Electron dev.

## User data locations (never in the install dir)

- Store (identity + durable state): `%APPDATA%/@sable/desktop/sable-store.json`
- Logs: `%APPDATA%/<userData>/logs/sable.log` (leveled, rotated)
- Piper voice: `%APPDATA%/<userData>/piper/`

## Verify a build actually runs (don't trust "build succeeded")

```
apps/desktop/release/win-unpacked/Sable.exe --smoke
```

Launches, loads the production renderer, logs `packaged: true, mode: prod`, then
exits. This is the minimum "the packaged app works" check.
