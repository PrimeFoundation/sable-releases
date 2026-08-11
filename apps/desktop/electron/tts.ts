import { app } from "electron";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

/**
 * Local neural text-to-speech via Piper (https://github.com/rhasspy/piper) —
 * a small, fast, FULLY OFFLINE TTS. This is Sable's real voice: no cloud, no
 * per-word cost, nothing spoken ever leaves the machine, honoring the product's
 * local-first promise. The browser's speechSynthesis stays as a zero-setup
 * fallback; Piper is the quality tier.
 *
 * Piper ships as a native binary plus per-voice model files (`<voice>.onnx` and
 * its `<voice>.onnx.json`). Because those are large and platform-specific we do
 * NOT bundle them in the repo — the app looks for them in a known folder (or an
 * env override) and, until they're present, simply reports unavailable so the
 * renderer falls back. A packaged build will bundle a default voice in its
 * resources; this same resolver finds it there too.
 */

/** Where a dev drops piper + a voice model: %APPDATA%/Sable/piper (or ~/.config/Sable/piper). */
function piperDir(): string {
  return process.env.SABLE_PIPER_DIR || path.join(app.getPath("userData"), "piper");
}

function binName(): string {
  return process.platform === "win32" ? "piper.exe" : "piper";
}

/** Resolve the piper executable: explicit env override, else <piperDir>/piper[.exe]. */
function resolveBin(): string | null {
  const env = process.env.SABLE_PIPER_BIN;
  if (env && fs.existsSync(env)) return env;
  const guess = path.join(piperDir(), binName());
  return fs.existsSync(guess) ? guess : null;
}

/** Resolve the voice model: env override, else the first *.onnx in <piperDir>. */
function resolveVoice(): string | null {
  const env = process.env.SABLE_PIPER_VOICE;
  if (env && fs.existsSync(env)) return env;
  const dir = piperDir();
  try {
    const onnx = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".onnx")).sort();
    if (onnx[0]) return path.join(dir, onnx[0]);
  } catch {
    /* dir doesn't exist yet */
  }
  return null;
}

export interface TtsStatus {
  engine: "piper";
  available: boolean;
  /** Human-readable voice name (the model filename, minus extension). */
  voice?: string;
  /** The folder the user should drop piper + a voice into (shown in setup UI). */
  dir: string;
  /** Why it's unavailable, when it is — surfaced to guide setup. */
  detail?: string;
  /** How many speakers the model carries (>1 → the speaker selector applies). */
  speakers?: number;
}

/** Read num_speakers from a voice's sidecar config (piper's <voice>.onnx.json). */
function speakerCount(voicePath: string): number {
  try {
    const cfg = JSON.parse(fs.readFileSync(`${voicePath}.json`, "utf8")) as { num_speakers?: number };
    return typeof cfg.num_speakers === "number" && cfg.num_speakers > 0 ? cfg.num_speakers : 1;
  } catch {
    return 1;
  }
}

export function ttsStatus(): TtsStatus {
  const dir = piperDir();
  const bin = resolveBin();
  const voice = resolveVoice();
  if (!bin) return { engine: "piper", available: false, dir, detail: "piper executable not found" };
  if (!voice) return { engine: "piper", available: false, dir, detail: "no voice model (*.onnx) found" };
  return {
    engine: "piper",
    available: true,
    dir,
    voice: path.basename(voice).replace(/\.onnx$/i, ""),
    speakers: speakerCount(voice),
  };
}

/** Strip markdown noise so the voice doesn't read symbols aloud; collapse to one line. */
function speakable(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " code block ")
    .replace(/[`*_#>|~]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 3000);
}

export interface SynthResult {
  ok: boolean;
  /** WAV audio as base64, when ok. */
  wav?: string;
  error?: string;
}

/**
 * Synthesize text to a WAV (base64). Runs piper as a child process, writing the
 * text on stdin and reading a temp WAV back. Never throws — a failure returns
 * {ok:false} so the caller can fall back to the browser voice.
 */
export function synthesize(text: string, opts?: { rate?: number; speaker?: number }): Promise<SynthResult> {
  return new Promise((resolve) => {
    const bin = resolveBin();
    const voice = resolveVoice();
    if (!bin || !voice) return resolve({ ok: false, error: "piper not configured" });
    const clean = speakable(text);
    if (!clean) return resolve({ ok: false, error: "nothing to speak" });

    const outFile = path.join(os.tmpdir(), `sable-tts-${process.pid}-${Date.now()}.wav`);
    const args = ["--model", voice, "--output_file", outFile];
    // length_scale < 1 speeds speech up; map an optional rate (1 = normal).
    if (opts?.rate && opts.rate > 0) args.push("--length_scale", String(1 / opts.rate));
    // Multi-speaker models (e.g. LibriTTS-R) pick a voice by index; clamp to range.
    if (opts?.speaker != null && Number.isFinite(opts.speaker)) {
      const n = speakerCount(voice);
      const id = Math.max(0, Math.min(Math.floor(opts.speaker), n - 1));
      if (n > 1) args.push("--speaker", String(id));
    }

    let settled = false;
    const done = (r: SynthResult) => {
      if (settled) return;
      settled = true;
      try { fs.existsSync(outFile) && fs.unlinkSync(outFile); } catch { /* best effort */ }
      resolve(r);
    };

    let child;
    try {
      child = spawn(bin, args, { stdio: ["pipe", "ignore", "pipe"] });
    } catch (e) {
      return done({ ok: false, error: e instanceof Error ? e.message : "spawn failed" });
    }

    let stderr = "";
    child.stderr?.on("data", (d) => (stderr += String(d)));
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      done({ ok: false, error: "piper timed out" });
    }, 20_000);

    child.on("error", (e) => { clearTimeout(timer); done({ ok: false, error: e.message }); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return done({ ok: false, error: `piper exited ${code}: ${stderr.slice(0, 200)}` });
      try {
        const wav = fs.readFileSync(outFile).toString("base64");
        done({ ok: true, wav });
      } catch (e) {
        done({ ok: false, error: e instanceof Error ? e.message : "read failed" });
      }
    });

    child.stdin?.write(clean);
    child.stdin?.end();
  });
}
