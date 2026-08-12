import type { EngineId, Pcm, VoiceConfig, VoiceEngine, VoiceHealth } from "./types.js";
import { SupertonicEngine } from "./supertonic.js";
import { KokoroEngine } from "./kokoro.js";
import { loadVoiceConfig, saveVoiceConfig } from "./config.js";

/**
 * The voice router: Sable's single entry point for speech. Preloads both engines
 * at startup, prefers Supertonic, and falls back to Kokoro ONLY when Supertonic
 * fails, is unavailable, or misses the configured deadline. Every synthesis logs
 * which engine produced it and — on a fallback — why. It never reverts to Piper.
 */

export interface SynthOutcome extends Pcm {
  engine: EngineId;
  fell_back: boolean;
  reason?: string;
  ms: number;
}

type Logger = (level: "info" | "warn", event: string, data: Record<string, unknown>) => void;

export class VoiceRouter {
  private supertonic = new SupertonicEngine();
  private kokoro = new KokoroEngine();
  private cfg: VoiceConfig;
  private log: Logger;

  constructor(log?: Logger) {
    this.cfg = loadVoiceConfig();
    this.log = log ?? (() => {});
  }

  private engine(id: EngineId): VoiceEngine {
    return id === "kokoro" ? this.kokoro : this.supertonic;
  }

  config(): VoiceConfig {
    return this.cfg;
  }

  setConfig(patch: Partial<VoiceConfig>): VoiceConfig {
    this.cfg = saveVoiceConfig(patch);
    this.supertonic.totalStep = this.cfg.totalStep;
    return this.cfg;
  }

  /** Preload both engines once. Tolerant: a missing engine is logged, not fatal. */
  async preload(): Promise<void> {
    this.supertonic.totalStep = this.cfg.totalStep;
    const results = await Promise.allSettled([this.supertonic.load(), this.kokoro.load()]);
    for (const [i, r] of results.entries()) {
      const eng = i === 0 ? this.supertonic : this.kokoro;
      if (r.status === "fulfilled") {
        this.log("info", "voice.engine_ready", { engine: eng.id, voices: eng.voices() });
      } else {
        this.log("warn", "voice.engine_unavailable", { engine: eng.id, detail: eng.detail ?? String(r.reason) });
      }
    }
    const health = this.health();
    this.log("info", "voice.health", {
      available: health.available,
      active: health.active,
      engines: health.engines.map((e) => ({ id: e.id, ready: e.ready })),
    });
  }

  /** Synthesize one chunk. Primary within deadline, else fall back — always logged. */
  async synth(text: string, opts?: { voice?: string; speed?: number }): Promise<SynthOutcome> {
    const t0 = Date.now();
    const speed = opts?.speed ?? this.cfg.speed;
    const primary = this.engine(this.cfg.primary);
    const primaryVoice = opts?.voice ?? this.cfg.primaryVoice;

    // Try the primary engine, bounded by the synthesis deadline.
    if (primary.ready) {
      try {
        const pcm = await this.withDeadline(
          primary.synth({ text, voice: primaryVoice, speed }),
          this.cfg.deadlineMs,
        );
        this.log("info", "voice.synth", { engine: primary.id, voice: primaryVoice, ms: Date.now() - t0, chars: text.length });
        return { ...pcm, engine: primary.id, fell_back: false, ms: Date.now() - t0 };
      } catch (e) {
        const reason = e instanceof Error ? e.message : String(e);
        this.log("warn", "voice.fallback", { from: primary.id, reason, ms: Date.now() - t0 });
      }
    } else {
      this.log("warn", "voice.fallback", { from: primary.id, reason: primary.detail ?? "not ready" });
    }

    // Fall back.
    const fb = this.engine(this.cfg.fallback);
    if (!fb.ready) throw new Error(`no voice engine available (primary + fallback both down: ${fb.detail ?? "not ready"})`);
    const pcm = await fb.synth({ text, voice: this.cfg.fallbackVoice, speed });
    this.log("info", "voice.synth", { engine: fb.id, voice: this.cfg.fallbackVoice, ms: Date.now() - t0, fell_back: true });
    return { ...pcm, engine: fb.id, fell_back: true, reason: "primary unavailable/slow", ms: Date.now() - t0 };
  }

  /** Reject if a synthesis takes longer than the deadline (best-effort fallback trigger). */
  private withDeadline<T>(p: Promise<T>, ms: number): Promise<T> {
    if (!ms || ms <= 0) return p;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`deadline ${ms}ms exceeded`)), ms);
      p.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
    });
  }

  health(): VoiceHealth {
    const engines = [this.supertonic, this.kokoro].map((e) => ({
      id: e.id, ready: e.ready, voices: e.voices(), detail: e.detail,
    }));
    const active: EngineId | null = this.supertonic.ready
      ? this.cfg.primary === "supertonic" ? "supertonic" : this.cfg.primary
      : this.kokoro.ready ? "kokoro" : null;
    return {
      available: this.supertonic.ready || this.kokoro.ready,
      primary: this.cfg.primary,
      active,
      engines,
      config: this.cfg,
    };
  }

  /** Voice-test: render the same line through Supertonic F1/F2/F3 and Kokoro af_heart. */
  async voiceTest(line: string): Promise<Array<{ engine: EngineId; voice: string; ok: boolean; ms: number; samples?: number; error?: string }>> {
    const trials: Array<{ engine: EngineId; voice: string }> = [
      { engine: "supertonic", voice: "F1" },
      { engine: "supertonic", voice: "F2" },
      { engine: "supertonic", voice: "F3" },
      { engine: "kokoro", voice: "af_heart" },
    ];
    const out = [];
    for (const t of trials) {
      const eng = this.engine(t.engine);
      const t0 = Date.now();
      if (!eng.ready) {
        out.push({ ...t, ok: false, ms: 0, error: eng.detail ?? "not ready" });
        continue;
      }
      try {
        const pcm = await eng.synth({ text: line, voice: t.voice, speed: this.cfg.speed });
        out.push({ ...t, ok: true, ms: Date.now() - t0, samples: pcm.pcm.length });
      } catch (e) {
        out.push({ ...t, ok: false, ms: Date.now() - t0, error: e instanceof Error ? e.message : String(e) });
      }
    }
    this.log("info", "voice.voice_test", { results: out.map((r) => ({ engine: r.engine, voice: r.voice, ok: r.ok, ms: r.ms })) });
    return out;
  }
}
