import { VoiceRouter } from "./voice/router.js";
import type { VoiceConfig } from "./voice/types.js";

/**
 * Sable's voice, main-process side. This file is the stable seam the renderer talks
 * to (ttsStatus / synthesize) — unchanged in shape — now backed by the VoiceRouter:
 * Supertonic 3 primary, Kokoro-82M fallback, fully local. The old Piper path is gone;
 * we never silently revert to it.
 */

let router: VoiceRouter | null = null;

function log(level: "info" | "warn", event: string, data: Record<string, unknown>): void {
  // Mirror the app's structured console logging so engine choice + fallbacks are auditable.
  // eslint-disable-next-line no-console
  console.log(`[sable] ${level.toUpperCase()} ${event}`, data);
}

function getRouter(): VoiceRouter {
  if (!router) router = new VoiceRouter(log);
  return router;
}

/** Preload both engines at startup (called once from main). Never throws. */
export async function preloadVoice(): Promise<void> {
  try {
    await getRouter().preload();
  } catch (e) {
    log("warn", "voice.preload_failed", { error: e instanceof Error ? e.message : String(e) });
  }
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

/** Encode mono float32 PCM as a base64 16-bit WAV (what the renderer plays). */
function pcmToWavBase64(pcm: Float32Array, sampleRate: number): string {
  const dataSize = pcm.length * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < pcm.length; i++) {
    const c = Math.max(-1, Math.min(1, pcm[i]!));
    buf.writeInt16LE(Math.floor(c * 32767), 44 + i * 2);
  }
  return buf.toString("base64");
}

export interface TtsStatus {
  engine: string;
  available: boolean;
  voice?: string;
  /** Present for interface compatibility with the old Piper status. */
  dir: string;
  detail?: string;
  speakers?: number;
  /** Full multi-engine health (new). */
  health?: ReturnType<VoiceRouter["health"]>;
}

/** Voice health in a shape the renderer's existing status reader tolerates. */
export function ttsStatus(): TtsStatus {
  const h = getRouter().health();
  const active = h.engines.find((e) => e.id === h.active);
  return {
    engine: h.active ?? "none",
    available: h.available,
    voice: h.active === h.primary ? h.config.primaryVoice : h.config.fallbackVoice,
    dir: "",
    detail: h.available ? undefined : h.engines.map((e) => e.detail).filter(Boolean).join("; ") || "no voice engine ready",
    speakers: active?.voices.length ?? 1,
    health: h,
  };
}

export interface SynthResult {
  ok: boolean;
  wav?: string;
  error?: string;
  engine?: string;
  fellBack?: boolean;
}

/**
 * Synthesize one chunk to a base64 WAV. Accepts the new {voice, speed} and tolerates
 * the legacy {rate} (mapped to speed) so callers need not all change at once.
 */
export async function synthesize(
  text: string,
  opts?: { voice?: string; speed?: number; rate?: number },
): Promise<SynthResult> {
  const clean = speakable(text);
  if (!clean) return { ok: false, error: "nothing to speak" };
  const speed = opts?.speed ?? opts?.rate;
  try {
    const r = await getRouter().synth(clean, { voice: opts?.voice, speed });
    return { ok: true, wav: pcmToWavBase64(r.pcm, r.sampleRate), engine: r.engine, fellBack: r.fell_back };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Run the same line through Supertonic F1/F2/F3 and Kokoro af_heart (audition). */
export function voiceTest(line: string) {
  return getRouter().voiceTest(line);
}

export function getVoiceConfig(): VoiceConfig {
  return getRouter().config();
}

export function setVoiceConfig(patch: Partial<VoiceConfig>): VoiceConfig {
  return getRouter().setConfig(patch);
}
