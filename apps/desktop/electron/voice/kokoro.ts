import { app } from "electron";
import fs from "node:fs";
import path from "node:path";
import type { Pcm, SynthRequest, VoiceEngine } from "./types.js";

/**
 * Kokoro-82M — Sable's fallback voice (StyleTTS2-based, runs on onnxruntime-node
 * via the kokoro-js package, which bundles the tokenizer + phonemizer). Used only
 * when Supertonic fails, is unavailable, or misses its deadline. Fully offline once
 * the model is cached locally; the cache lives under userData so no network call is
 * made during normal synthesis.
 */

const MODEL_ID = "onnx-community/Kokoro-82M-ONNX";

// kokoro-js is ESM + heavy; load it lazily so startup isn't blocked if unused.
type KokoroTTSType = {
  generate(text: string, opts: { voice: string; speed: number }): Promise<{ audio: Float32Array; sampling_rate: number }>;
  list_voices?: () => string[];
};

export class KokoroEngine implements VoiceEngine {
  readonly id = "kokoro" as const;
  readonly displayName = "Kokoro-82M";
  ready = false;
  detail?: string;

  private tts: KokoroTTSType | null = null;
  private voiceList: string[] = ["af_heart"];

  /** Point the HF cache at userData so the model is fetched once, then stays local. */
  private cacheDir(): string {
    const dir = path.join(app.getPath("userData"), "voices", "kokoro-cache");
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {
      /* best effort */
    }
    return dir;
  }

  async load(): Promise<void> {
    // Route transformers.js caching to our local dir; allow the one-time fetch,
    // then everything runs from cache offline.
    process.env.HF_HOME = this.cacheDir();
    process.env.TRANSFORMERS_CACHE = this.cacheDir();
    try {
      const mod = (await import("kokoro-js")) as unknown as {
        KokoroTTS: { from_pretrained(id: string, opts: { dtype: string; device: string }): Promise<KokoroTTSType> };
      };
      this.tts = await mod.KokoroTTS.from_pretrained(MODEL_ID, { dtype: "q8", device: "cpu" });
      if (typeof this.tts.list_voices === "function") {
        const v = this.tts.list_voices();
        if (Array.isArray(v) && v.length) this.voiceList = v;
      }
      this.ready = true;
      this.detail = undefined;
    } catch (e) {
      this.detail = `Kokoro unavailable: ${e instanceof Error ? e.message : String(e)}`;
      throw new Error(this.detail);
    }
  }

  voices(): string[] {
    return this.voiceList;
  }

  async synth(req: SynthRequest): Promise<Pcm> {
    if (!this.ready || !this.tts) throw new Error("kokoro not loaded");
    const voice = req.voice && this.voiceList.includes(req.voice) ? req.voice : "af_heart";
    const speed = req.speed && req.speed > 0 ? req.speed : 1.0;
    const out = await this.tts.generate(req.text, { voice, speed });
    return { pcm: out.audio, sampleRate: out.sampling_rate };
  }
}
