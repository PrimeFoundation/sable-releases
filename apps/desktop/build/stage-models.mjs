// Stage the renderer-loaded model (Florence-2) into public/ so Vite copies it into
// dist and the packaged renderer can fetch it locally (fully offline). The main-
// process models (Supertonic, Kokoro) are bundled via electron-builder extraResources
// instead, since the main process reads them from the filesystem.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..", ".."); // apps/desktop/build -> repo root

// Keep the bundled ONNX-runtime wasm in sync with the installed onnxruntime-web, so a
// dependency bump can't leave a stale wasm that breaks Whisper/vision at load time
// ("_OrtGetInputOutputMetadata is not a function"). Copy the current dist wasm+loader.
const ortDist = path.join(repo, "node_modules", "onnxruntime-web", "dist");
const ortDest = path.join(here, "..", "public", "ort");
for (const f of ["ort-wasm-simd-threaded.jsep.wasm", "ort-wasm-simd-threaded.jsep.mjs"]) {
  const s = path.join(ortDist, f);
  if (fs.existsSync(s)) {
    fs.mkdirSync(ortDest, { recursive: true });
    fs.copyFileSync(s, path.join(ortDest, f));
  }
}
console.log("[stage-models] synced onnxruntime-web wasm → public/ort");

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
