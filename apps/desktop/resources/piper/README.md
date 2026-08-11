# Bundled Piper voice

This folder is **staged into the installer** (electron-builder `extraResources`
copies it to `resources/piper` in the packaged app) so Sable's neural voice works
the moment it is installed — no manual setup on the user's machine.

The actual binaries are **not committed** (native `piper.exe` + DLLs + a ~75 MB
`.onnx` voice model — too large for git). Only this README and a `.gitkeep` are
tracked. Populate the folder before packaging:

```bash
node build/stage-piper.mjs
```

That copies a working Piper install (binary, DLLs, `espeak-ng-data`, and a default
`*.onnx` voice + its `.onnx.json`) from `SABLE_PIPER_DIR` or the user-data piper
dir into this folder. See `electron/tts.ts` for how the app resolves Piper at
runtime: env override → user-data `piper/` (owner-added voices win) → this bundled
dir.

Expected contents (Windows): `piper.exe`, `onnxruntime.dll`,
`piper_phonemize.dll`, `espeak-ng.dll`, `espeak-ng-data/`, one `*.onnx` voice and
its `*.onnx.json`.
