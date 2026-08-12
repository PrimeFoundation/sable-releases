/**
 * Sable's local voice system. Two fully-offline neural engines behind one interface:
 *   - Supertonic 3 (primary): a fast 4-stage ONNX pipeline, female voices F1–F5.
 *   - Kokoro-82M (fallback): StyleTTS2-based, voice af_heart.
 * Nothing leaves the machine during synthesis. The router (see router.ts) preloads
 * both at startup, prefers Supertonic, and falls back to Kokoro only on failure,
 * unavailability, or a missed synthesis deadline — never silently back to Piper.
 */

export type EngineId = "supertonic" | "kokoro";

/** Raw synthesized audio: mono float32 PCM in [-1,1] at the engine's native rate. */
export interface Pcm {
  pcm: Float32Array;
  sampleRate: number;
}

export interface SynthRequest {
  text: string;
  /** Engine-specific voice id (e.g. "F1" for Supertonic, "af_heart" for Kokoro). */
  voice?: string;
  /** 1 = normal; >1 faster, <1 slower. */
  speed?: number;
  signal?: AbortSignal;
}

/** A loadable neural voice engine. Implementations preload once and stay resident. */
export interface VoiceEngine {
  readonly id: EngineId;
  readonly displayName: string;
  /** Preload models + assets. Resolves when ready; rejects if assets are missing. */
  load(): Promise<void>;
  /** True once load() has succeeded. */
  readonly ready: boolean;
  /** Voice ids this engine offers (e.g. ["F1".."F5"] or ["af_heart"]). */
  voices(): string[];
  /** Synthesize one chunk of text to PCM. Should throw on failure (router handles fallback). */
  synth(req: SynthRequest): Promise<Pcm>;
  /** Why the engine isn't ready, when it isn't (missing files, etc.). */
  readonly detail?: string;
}

/** Owner-tunable voice configuration (persisted). */
export interface VoiceConfig {
  primary: EngineId;
  primaryVoice: string;
  fallback: EngineId;
  fallbackVoice: string;
  /** Global speaking rate. */
  speed: number;
  /** Max ms to wait for the primary engine before falling back for a chunk. */
  deadlineMs: number;
  /** Supertonic diffusion steps — higher = better quality, slower. */
  totalStep: number;
}

export const DEFAULT_VOICE_CONFIG: VoiceConfig = {
  primary: "supertonic",
  primaryVoice: "F1",
  fallback: "kokoro",
  fallbackVoice: "af_heart",
  speed: 1.0,
  deadlineMs: 8000,
  totalStep: 16,
};

/** Per-engine readiness, surfaced to the UI + startup health check. */
export interface EngineHealth {
  id: EngineId;
  ready: boolean;
  voices: string[];
  detail?: string;
}

export interface VoiceHealth {
  available: boolean;
  primary: EngineId;
  active: EngineId | null;
  engines: EngineHealth[];
  config: VoiceConfig;
}
