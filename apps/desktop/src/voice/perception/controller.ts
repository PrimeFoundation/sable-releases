import {
  PerceptionEngine,
  isStopWord,
  isBackchannel,
  verbalNonverbal,
  type AudioClass,
  type PerceptionConfig,
  type PerceptionDecision,
  type VisionEventKind,
} from "@sable/core";
import { MediapipeSoundEvents, type SoundEventProvider } from "./SoundEventProvider";

/**
 * Renderer-side perception controller. It owns the (tested, provider-agnostic)
 * PerceptionEngine and connects it to the live mic: transcripts from Whisper and
 * nonverbal sound-events from YAMNet both flow through the engine, which decides
 * turn-taking and social asides. Audio and vision never trigger speech on their
 * own — everything is fused here first (vision arrives in Phase 2).
 */

export interface TranscriptDecision {
  /** Sable should stop talking and hand over the turn. */
  yield: boolean;
  /** This utterance is a real turn worth sending to the model. */
  send: boolean;
  /** A brief social aside to speak (rare on the transcript path). */
  aside?: string;
}

interface ControllerHooks {
  /** Speak a brief social aside (inserted at the next clause boundary). */
  onAside: (text: string) => void;
  /** True while Sable is speaking (so we can mark her own audio / gate reactions). */
  isSpeaking: () => boolean;
  /** A raised hand / stop gesture: pause at the boundary and offer the floor. */
  onOfferFloor?: () => void;
  /** Optional debug sink for the perception timeline. */
  onDebug?: (line: string) => void;
}

const YAMNET_WINDOW_S = 0.975; // MediaPipe AudioClassifier expects ~0.975s windows
const MIN_CLASSIFY_INTERVAL_MS = 650; // throttle sound-event inference

const VISION_ASIDE_COOLDOWN_MS = 12_000; // don't repeat a gesture aside within this window

export class PerceptionController {
  private engine: PerceptionEngine;
  private sounds: SoundEventProvider = new MediapipeSoundEvents();
  private hooks: ControllerHooks;
  private lastVisionAsideAt = 0;
  private buf: Float32Array[] = [];
  private bufLen = 0;
  private lastClassifyAt = 0;
  private nowFn: () => number;

  constructor(hooks: ControllerHooks, cfg?: Partial<PerceptionConfig>, nowFn?: () => number) {
    this.hooks = hooks;
    this.engine = new PerceptionEngine(cfg);
    this.nowFn = nowFn ?? (() => Date.now());
  }

  async loadSoundEvents(): Promise<boolean> {
    await this.sounds.load();
    if (this.sounds.ready) this.hooks.onDebug?.("sound-events: YAMNet ready");
    else this.hooks.onDebug?.("sound-events: unavailable (speech-only turn-taking)");
    return this.sounds.ready;
  }

  config(): PerceptionConfig {
    return this.engine.config();
  }
  setConfig(patch: Partial<PerceptionConfig>): PerceptionConfig {
    return this.engine.setConfig(patch);
  }

  // Lifecycle — keep the engine's turn state in sync with playback.
  sableSpeaking(on: boolean): void {
    if (on) this.engine.sableStartedSpeaking();
    else this.engine.sableFinished();
  }

  /** Classify a transcript and decide whether it yields / is a real turn. */
  onTranscript(text: string): TranscriptDecision {
    const t = text.trim();
    if (!t) return { yield: false, send: false };

    // ASR sometimes transcribes a nonverbal sound as a word ("achoo"). Route it
    // as the nonverbal event so Sable answers with a light "Bless you" instead of
    // sending it to the model as a turn (which read a sneeze as distress — #30).
    const asVerbalNonverbal = verbalNonverbal(t);
    if (asVerbalNonverbal) {
      const d = this.engine.observe({
        class: "human_nonverbal",
        nonverbal: asVerbalNonverbal,
        confidence: 0.9,
        text: t,
        fromPlayback: false,
        ts: this.nowFn(),
      });
      this.debug(d, `heard verbal ${asVerbalNonverbal} "${t}"`);
      return { yield: false, send: false, aside: d.aside?.suggestion };
    }

    const cls: AudioClass = isStopWord(t) ? "urgent_command" : isBackchannel(t) ? "backchannel" : "directed_speech";
    const d = this.engine.observe(
      {
        class: cls,
        confidence: 0.85,
        text: t,
        durationMs: Math.min(4000, 250 + t.length * 55),
        fromPlayback: false,
        ts: this.nowFn(),
      },
      undefined,
    );
    this.debug(d, `heard "${t}"`);
    const yields = d.directive === "stop_and_listen";
    // Backchannels register but are not sent as a new turn; real speech is sent.
    const send = cls !== "backchannel";
    return { yield: yields, send, aside: d.aside?.suggestion };
  }

  /**
   * Feed a mono frame (any rate) from the mic tap. Buffers to a YAMNet window and
   * classifies on a throttle. Emits a social aside via the hook when appropriate.
   */
  feedFrame(frame: Float32Array, sampleRate: number): void {
    if (!this.sounds.ready) return;
    this.buf.push(frame);
    this.bufLen += frame.length;
    const need = Math.floor(YAMNET_WINDOW_S * sampleRate);
    if (this.bufLen < need) return;

    const now = this.nowFn();
    if (now - this.lastClassifyAt < MIN_CLASSIFY_INTERVAL_MS) {
      this.trim(need);
      return;
    }
    this.lastClassifyAt = now;

    const window = this.flatten(need);
    this.trim(Math.floor(need / 2)); // keep half for overlap
    const ev = this.sounds.classify(window, sampleRate);
    if (!ev || ev.kind === null) return;

    const d = this.engine.observe({
      class: "human_nonverbal",
      nonverbal: ev.kind,
      confidence: ev.confidence,
      // Sable does not sneeze/cough; a nonverbal during her speech is the user's.
      fromPlayback: false,
      ts: now,
    });
    this.debug(d, `sound:${ev.kind} ${(ev.confidence * 100) | 0}%`);
    if (d.directive === "insert_aside" && d.aside) this.hooks.onAside(d.aside.suggestion);
  }

  /** Route a peripheral-vision cue through the engine (Phase 2). */
  observeVisionEvent(kind: VisionEventKind, confidence: number): void {
    const d = this.engine.observeVision({ kind, confidence, ts: this.nowFn() });
    // Log EVERY cue so camera tracking is visible/verifiable in the Terminal.
    this.hooks.onDebug?.(`saw ${kind} ${(confidence * 100) | 0}% → ${d.directive}`);
    // A spoken gesture aside ("Want to correct me?") must not repeat rapidly.
    const now = this.nowFn();
    const speakAside = (text: string) => {
      if (now - this.lastVisionAsideAt < VISION_ASIDE_COOLDOWN_MS) return;
      this.lastVisionAsideAt = now;
      this.hooks.onAside(text);
    };
    if (d.directive === "clarify" && d.aside) speakAside(d.aside.suggestion);
    else if (d.directive === "pause_at_boundary") this.hooks.onOfferFloor?.();
    else if (d.directive === "insert_aside" && d.aside) speakAside(d.aside.suggestion);
  }

  private flatten(need: number): Float32Array {
    const out = new Float32Array(this.bufLen);
    let o = 0;
    for (const f of this.buf) {
      out.set(f, o);
      o += f.length;
    }
    return out.subarray(Math.max(0, out.length - need));
  }

  private trim(keep: number): void {
    // Collapse the buffer to the last `keep` samples.
    if (this.bufLen <= keep) return;
    const merged = new Float32Array(this.bufLen);
    let o = 0;
    for (const f of this.buf) {
      merged.set(f, o);
      o += f.length;
    }
    const tail = merged.slice(merged.length - keep);
    this.buf = [tail];
    this.bufLen = tail.length;
  }

  private debug(d: PerceptionDecision, ctx: string): void {
    this.hooks.onDebug?.(`${ctx} → ${d.attention.level} (${d.attention.reason}); state=${d.state}`);
  }

  close(): void {
    this.sounds.close();
    this.buf = [];
    this.bufLen = 0;
  }
}
