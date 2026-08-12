// Stage the renderer-loaded model (Florence-2) into public/ so Vite copies it into
// dist and the packaged renderer can fetch it locally (fully offline). The main-
// process models (Supertonic, Kokoro) are bundled via electron-builder extraResources
// instead, since the main process reads them from the filesystem.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..", ".."); // apps/desktop/build -> repo root
const src = path.join(repo, "models", "hf", "onnx-community", "Florence-2-base-ft");
const destDir = path.join(here, "..", "public", "hf", "onnx-community");
const dest = path.join(destDir, "Florence-2-base-ft");

if (!fs.existsSync(path.join(src, "config.json"))) {
  console.warn(`[stage-models] Florence-2 not found at ${src} — renderer VLM will fall back to on-demand download.`);
  process.exit(0);
}
fs.rmSync(dest, { recursive: true, force: true });
fs.mkdirSync(destDir, { recursive: true });
fs.cpSync(src, dest, { recursive: true });
const size = fs.readdirSync(path.join(dest, "onnx")).length;
console.log(`[stage-models] staged Florence-2 (${size} onnx files) → public/hf/onnx-community/Florence-2-base-ft`);
