import { app } from "electron";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Local neural text-to-speech via Piper (https://github.com/rhasspy/piper) —
 * a small, fast, FULLY OFFLINE TTS. This is Sable's real voice: no cloud, no
 * per-word cost, nothing spoken ever leaves the machine, honoring the product's
 * local-first promise. The browser's speechSynthesis stays as a zero-setup
 * fallback; Piper is the quality tier.
 *
 * Piper ships as a native binary plus per-voice model files (`<voice>.onnx` and
 * its `<voice>.onnx.json`). A packaged build BUNDLES a default voice + the binary
 * under resources/piper (see extraResources), so neural voice works the moment
 * Sable is installed — no manual setup. The resolver searches, in order:
 *   1. an explicit env override (dev / power users),
 *   2. the user-data piper dir (voices the OWNER added themselves win),
 *   3. the bundled resources dir (what ships with the app).
 * If none has both the binary and a voice, it reports unavailable and the
 * renderer falls back to the browser voice.
 */

/** User-data piper dir: voices the owner drops in themselves take precedence. */
function userPiperDir(): string {
  return path.join(app.getPath("userData"), "piper");
}

/** The piper dir shipped inside the app: resources/piper packaged, ../resources/piper in dev. */
function bundledPiperDir(): string {
  // Packaged: <app>/resources/piper (process.resourcesPath). Dev: apps/desktop/resources/piper.
  return app.isPackaged
    ? path.join(process.resourcesPath, "piper")
    : path.join(__dirname, "..", "resources", "piper");
}

/** Candidate roots, highest precedence first. Env override → user dir → bundled. */
function piperRoots(): string[] {
  const roots: string[] = [];
  if (process.env.SABLE_PIPER_DIR) roots.push(process.env.SABLE_PIPER_DIR);
  roots.push(userPiperDir());
  roots.push(bundledPiperDir());
  return roots;
}

/** The active piper dir — the first candidate that actually holds the binary, else the user dir. */
function piperDir(): string {
  for (const r of piperRoots()) {
    if (fs.existsSync(path.join(r, binName()))) return r;
  }
  return userPiperDir();
}

function binName(): string {
  return process.platform === "win32" ? "piper.exe" : "piper";
}

/** Resolve the piper executable: env override, else the first root that has it. */
function resolveBin(): string | null {
  const env = process.env.SABLE_PIPER_BIN;
  if (env && fs.existsSync(env)) return env;
  for (const r of piperRoots()) {
    const guess = path.join(r, binName());
    if (fs.existsSync(guess)) return guess;
  }
  return null;
}

/** Resolve the voice model: env override, else the first *.onnx across the roots. */
function resolveVoice(): string | null {
  const env = process.env.SABLE_PIPER_VOICE;
  if (env && fs.existsSync(env)) return env;
  for (const r of piperRoots()) {
    try {
      const onnx = fs.readdirSync(r).filter((f) => f.toLowerCase().endsWith(".onnx")).sort();
      if (onnx[0]) return path.join(r, onnx[0]);
    } catch {
      /* dir doesn't exist yet — try the next root */
    }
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
export interface SynthOpts {
  /** Speaking rate; 1 = normal, >1 faster, <1 slower (maps to length_scale). */
  rate?: number;
  /** Multi-speaker voice index. */
  speaker?: number;
  /** Voice variability / expressiveness (piper noise_scale). Higher = more varied. */
  noiseScale?: number;
  /** Cadence naturalness (piper noise_w). Higher = more rhythmic variation. */
  noiseW?: number;
  /** Seconds of silence inserted between sentences (piper sentence_silence). */
  sentenceSilence?: number;
}

export function synthesize(text: string, opts?: SynthOpts): Promise<SynthResult> {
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
    // Expressiveness knobs — these are what get a voice from "fine" to "right".
    // Passed straight through to piper; only when the caller sets them, else the
    // model's own defaults apply.
    if (opts?.noiseScale != null && Number.isFinite(opts.noiseScale) && opts.noiseScale >= 0) {
      args.push("--noise_scale", String(opts.noiseScale));
    }
    if (opts?.noiseW != null && Number.isFinite(opts.noiseW) && opts.noiseW >= 0) {
      args.push("--noise_w", String(opts.noiseW));
    }
    if (opts?.sentenceSilence != null && Number.isFinite(opts.sentenceSilence) && opts.sentenceSilence >= 0) {
      args.push("--sentence_silence", String(opts.sentenceSilence));
    }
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
