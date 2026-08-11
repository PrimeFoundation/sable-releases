/**
 * Post-package identity patch for the unpacked Windows build.
 *
 * electron-builder normally rewrites the exe's version info + icon during its
 * finalize step — but on a machine WITHOUT Windows Developer Mode that step
 * aborts (it can't extract the macOS symlinks in its signing toolchain). The
 * unpacked Sable.exe is still produced; this script applies the same identity +
 * icon rcedit would have, so `release/win-unpacked/Sable.exe` is a proper "Sable"
 * app even without Developer Mode.
 *
 * Run after `npm run package:dir`:  node build/finish-win.mjs
 * (When Developer Mode IS enabled, `npm run package` builds the full NSIS
 * installer and this isn't needed.)
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const exe = path.resolve(dir, "..", "release", "win-unpacked", "Sable.exe");
const icon = path.join(dir, "icon.ico");

if (!fs.existsSync(exe)) {
  console.error(`Sable.exe not found at ${exe} — run "npm run package:dir" first.`);
  process.exit(1);
}

// Find an rcedit-x64.exe (electron-builder caches it under winCodeSign).
function findRcedit() {
  const cache = path.join(os.homedir(), "AppData", "Local", "electron-builder", "Cache", "winCodeSign");
  try {
    for (const d of fs.readdirSync(cache)) {
      const p = path.join(cache, d, "rcedit-x64.exe");
      if (fs.existsSync(p)) return p;
    }
  } catch {
    /* no cache */
  }
  return null;
}

const rcedit = findRcedit();
if (!rcedit) {
  console.error("rcedit-x64.exe not found. Run `npm run package` once (it downloads the toolchain), or enable Developer Mode.");
  process.exit(1);
}

const version = JSON.parse(fs.readFileSync(path.resolve(dir, "..", "package.json"), "utf8")).version + ".0";
execFileSync(rcedit, [
  exe,
  "--set-icon", icon,
  "--set-version-string", "ProductName", "Sable",
  "--set-version-string", "FileDescription", "Sable",
  "--set-version-string", "CompanyName", "Marcus Stokes",
  "--set-version-string", "OriginalFilename", "Sable.exe",
  "--set-version-string", "InternalName", "Sable",
  "--set-version-string", "LegalCopyright", "Copyright (c) 2026 Marcus Stokes",
  "--set-file-version", version,
  "--set-product-version", version,
]);
console.log(`Patched identity + icon → ${exe}`);
