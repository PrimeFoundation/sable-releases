// Stage a working Piper install into apps/desktop/resources/piper so electron-
// builder can bundle it (extraResources) — giving a fresh install a neural voice
// with no user setup. The heavy binaries aren't committed to git; this repopulates
// them from a real Piper install before packaging.
//
// Source (first that exists):
//   1. $SABLE_PIPER_DIR
//   2. %APPDATA%/@sable/desktop/piper   (Windows user-data piper dir)
//   3. ~/.config/@sable/desktop/piper   (Linux)
//
// Usage:  node build/stage-piper.mjs
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dest = path.join(__dirname, "..", "resources", "piper");

function candidates() {
  const c = [];
  if (process.env.SABLE_PIPER_DIR) c.push(process.env.SABLE_PIPER_DIR);
  const appData = process.env.APPDATA || path.join(os.homedir(), ".config");
  c.push(path.join(appData, "@sable", "desktop", "piper"));
  c.push(path.join(os.homedir(), ".config", "@sable", "desktop", "piper"));
  return c;
}

const src = candidates().find((d) => {
  try {
    const bin = process.platform === "win32" ? "piper.exe" : "piper";
    return fs.existsSync(path.join(d, bin));
  } catch {
    return false;
  }
});

if (!src) {
  console.error("stage-piper: no Piper install found. Set SABLE_PIPER_DIR to a folder");
  console.error("containing piper[.exe] + a *.onnx voice, then re-run.");
  process.exit(1);
}

// Skip our own bookkeeping + any stray artifacts; copy everything else recursively.
const SKIP = new Set([".gitkeep", "README.md", "pkgconfig", "piper_err.txt"]);
fs.mkdirSync(dest, { recursive: true });

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const s = path.join(from, entry.name);
    const d = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

copyDir(src, dest);

const onnx = fs.readdirSync(dest).filter((f) => f.toLowerCase().endsWith(".onnx"));
const bin = process.platform === "win32" ? "piper.exe" : "piper";
const okBin = fs.existsSync(path.join(dest, bin));
console.log(`stage-piper: copied from ${src}`);
console.log(`  binary: ${okBin ? "yes" : "MISSING"}  voices: ${onnx.join(", ") || "NONE"}`);
if (!okBin || onnx.length === 0) {
  console.error("stage-piper: staged folder is incomplete (need binary + a *.onnx voice).");
  process.exit(1);
}
