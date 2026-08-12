import type { Conversation } from "./speech";

/**
 * Local speech-to-text with Whisper (transformers.js) — runs entirely on the
 * machine, no cloud. This is what makes hands-free listening work in Electron,
 * where the browser's own speech recognition has no engine behind it. The model
 * downloads once (~40MB) then runs offline.
 *
 * Audio is captured at 16kHz, segmented into utterances by a simple silence
 * detector, and each utterance is transcribed and delivered via onFinal.
 */
export type STTStatus = "idle" | "loading" | "listening" | "transcribing" | "error";

export function isWhisperSupported(): boolean {
  return typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
}

type Transcriber = (audio: Float32Array) => Promise<{ text: string }>;

// The loaded model is expensive to build (seconds) but cheap to keep. Build it
// AT MOST ONCE, shared across every session and toggle — guarded by a promise so
// two concurrent starts (e.g. React StrictMode's double-mount) can't each build
// their own copy.
let transcriberPromise: Promise<Transcriber> | null = null;
let asrDevice = "unknown"; // "webgpu" | "wasm" — which engine the model runs on

// All inference funnels through ONE model instance, which cannot run two calls
// at once (ONNX throws "Session already started" and can wedge). This chain
// serializes every transcription across every session, so overlapping mic loops
// queue instead of colliding — the real cause of intermittent no-response.
let inferChain: Promise<unknown> = Promise.resolve();
function exclusiveInfer<T>(fn: () => Promise<T>): Promise<T> {
  const run = inferChain.then(fn, fn);
  inferChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

// Only one capture session may be live. A newly-started session supersedes any
// prior one (again, StrictMode double-mount), so we never run two mic loops.
let activeConversation: Conversation | null = null;

/** Build the ASR pipeline once: try WebGPU (validated by warm-up), else CPU. */
async function buildTranscriber(): Promise<Transcriber> {
  const { pipeline, env } = await import("@huggingface/transformers");
  env.allowLocalModels = false;
  // Load the ONNX runtime from the app itself (bundled in /ort), not a CDN —
  // keeps voice offline and satisfies the strict CSP.
  try {
    (env.backends.onnx.wasm as { wasmPaths?: string }).wasmPaths = new URL("./ort/", document.baseURI).href;
  } catch {
    /* older shape */
  }
  const hasGPU = typeof navigator !== "undefined" && "gpu" in navigator;
  type Asr = (a: Float32Array, o?: Record<string, unknown>) => Promise<{ text: string }>;
  let asr: Asr;
  let device = "wasm";
  // Warm-up inference on 1s of silence. It compiles WebGPU shaders (so the first
  // REAL utterance isn't slow) AND proves the engine can actually run — if WebGPU
  // loads but inference throws (common in Electron), we catch it here and fall
  // back to CPU, instead of failing intermittently per-utterance.
  const warm = async (a: Asr) => {
    await a(new Float32Array(16000), { chunk_length_s: 30 });
  };
  try {
    if (!hasGPU) throw new Error("no-webgpu");
    const gpu = (await pipeline("automatic-speech-recognition", "onnx-community/whisper-base.en", {
      device: "webgpu",
      dtype: "fp32",
    })) as unknown as Asr;
    await warm(gpu); // validate + compile; throws here if GPU inference is unusable
    asr = gpu;
    device = "webgpu";
  } catch (gpuErr) {
    // eslint-disable-next-line no-console
    console.warn("[voice] WebGPU unavailable/failed inference, using CPU:", gpuErr);
    asr = (await pipeline("automatic-speech-recognition", "Xenova/whisper-tiny.en", {
      device: "wasm",
    })) as unknown as Asr;
    try {
      await warm(asr);
    } catch {
      /* wasm warm-up is best-effort */
    }
    device = "wasm";
  }
  // eslint-disable-next-line no-console
  console.log(`[voice] Whisper ready on ${device}`);
  asrDevice = device;
  // Every call is serialized through the shared chain — no concurrent runs.
  return (audio) => exclusiveInfer(() => asr(audio, { chunk_length_s: 30 }));
}

const SILENCE_RMS = 0.005; // below this = silence (a touch more sensitive for reliability)
const SILENCE_HANG_S = 0.5; // silence this long ends an utterance (lower = snappier reply)
const MIN_UTTERANCE_S = 0.3; // ignore blips shorter than this
// While Sable is speaking we keep listening for barge-in, but with a higher gate
// (so residual speaker audio doesn't trigger) and a minimum voiced run before we
// count it as "the user cut in" — that's when we stop Sable and take over.
const BARGE_RMS = 0.02;
const BARGE_MIN_S = 0.14;

export async function startWhisperConversation(
  onFinal: (text: string) => void,
  onStatus: (s: STTStatus) => void,
  onError?: (detail: string) => void,
  /** Suspected barge-in: the user may have started talking over Sable. */
  onSpeechStart?: () => void,
  /** The suspected barge-in turned out to be nothing real (echo/noise). */
  onSpeechAbort?: () => void,
  /** Every transcription result, accepted or not — for the developer terminal. */
  onHeard?: (text: string, accepted: boolean) => void,
  /** Raw mic frames (mono) for the perception layer's sound-event classifier. */
  onFrame?: (frame: Float32Array, sampleRate: number, speaking: boolean) => void,
  /** Audio constraints (selected mic + AEC/NS); defaults to system mic with AEC. */
  audioConstraints?: MediaTrackConstraints,
): Promise<Conversation | null> {
  if (!isWhisperSupported()) {
    onError?.("This environment has no microphone API (navigator.mediaDevices).");
    return null;
  }
  onStatus("loading");

  // Mic first — cheapest to fail, clearest error.
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints ?? { echoCancellation: true, noiseSuppression: true } });
  } catch (e) {
    const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    // eslint-disable-next-line no-console
    console.error("[voice] microphone failed:", e);
    onError?.(`Microphone: ${msg}`);
    onStatus("error");
    return null;
  }

  let transcriber: Transcriber;
  try {
    // Build once, ever; concurrent starts await the same promise.
    transcriber = await (transcriberPromise ??= buildTranscriber());
  } catch (e) {
    const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    // eslint-disable-next-line no-console
    console.error("[voice] whisper model load failed:", e);
    transcriberPromise = null; // don't cache the failure — allow a rebuild next time
    onError?.(`Model load: ${msg}`);
    onStatus("error");
    stream.getTracks().forEach((t) => t.stop());
    return null;
  }

  const AudioCtx = window.AudioContext || (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext!;
  const ctx = new AudioCtx({ sampleRate: 16000 });
  const rate = ctx.sampleRate;
  const source = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(4096, 1, 1);

  let active = true;
  let suspended = false;
  let speaking = false; // Sable is talking; keep listening for barge-in
  let voiced = false;
  let silenceSamples = 0;
  let voicedRun = 0;
  let startFired = false;
  let cur: Float32Array[] = []; // the utterance currently being captured
  const queue: { audio: Float32Array; wasBarge: boolean }[] = [];
  let draining = false;

  // Whisper expects 16 kHz mono. The capture context may run at 44.1/48 kHz, so
  // resample each utterance before inference — feeding the wrong rate yields
  // garbled audio and empty transcripts (a silent "no response"). No-op at 16k.
  const to16k = (audio: Float32Array): Float32Array => {
    if (rate === 16000) return audio;
    const ratio = 16000 / rate;
    const out = new Float32Array(Math.max(1, Math.round(audio.length * ratio)));
    for (let i = 0; i < out.length; i++) {
      const src = i / ratio;
      const i0 = Math.floor(src);
      const i1 = Math.min(i0 + 1, audio.length - 1);
      const f = src - i0;
      out[i] = audio[i0]! * (1 - f) + audio[i1]! * f;
    }
    return out;
  };

  // Transcribe queued utterances one at a time. Capture keeps running in
  // parallel (onaudioprocess is NOT blocked), so nothing spoken during
  // transcription is lost — that dropped audio was the cause of the fragmenting,
  // the flicker, and the pile-up latency.
  const drain = async () => {
    if (draining) return;
    draining = true;
    try {
      while (queue.length && active) {
        const { audio, wasBarge } = queue.shift()!;
        onStatus("transcribing");
        let real = false;
        try {
          const out = await transcriber(to16k(audio));
          const t = (out.text || "").trim();
          const accepted = !!t && !/^[\[(]?\s*(blank_audio|inaudible|music|silence|\.|you|thank you|thanks for watching)\s*[\])]?$/i.test(t);
          onHeard?.(t || "(empty)", accepted); // surface EVERY result for diagnosis
          if (accepted) {
            real = true;
            onFinal(t);
          }
        } catch (e) {
          // eslint-disable-next-line no-console
          console.error("[voice] transcription failed:", e);
          onHeard?.(`error: ${e instanceof Error ? e.message : String(e)}`, false);
        }
        // A flagged barge-in that produced no real words was a false alarm.
        if (wasBarge && !real) onSpeechAbort?.();
      }
    } finally {
      draining = false;
      onStatus(active && !suspended ? "listening" : "idle");
    }
  };

  // End of the current utterance (silence held long enough) — enqueue it whole.
  const endUtterance = () => {
    const captured = cur;
    const wasBarge = startFired;
    const total = captured.reduce((n, c) => n + c.length, 0);
    cur = [];
    voiced = false;
    silenceSamples = 0;
    voicedRun = 0;
    startFired = false;
    if (total < rate * MIN_UTTERANCE_S) {
      if (wasBarge) onSpeechAbort?.(); // too short — retract any barge-in flag
      return;
    }
    const audio = new Float32Array(total);
    let o = 0;
    for (const c of captured) {
      audio.set(c, o);
      o += c.length;
    }
    queue.push({ audio, wasBarge });
    void drain();
  };

  proc.onaudioprocess = (e) => {
    if (!active || suspended) return; // NOT gated on transcription — keep capturing
    const input = e.inputBuffer.getChannelData(0);
    // Tap for the perception layer (YAMNet sound-events) — a copy, since the buffer
    // is reused. Runs regardless of the VAD gate so a quiet sneeze still registers.
    if (onFrame) onFrame(new Float32Array(input), rate, speaking);
    let sum = 0;
    for (let i = 0; i < input.length; i++) sum += input[i]! * input[i]!;
    const rms = Math.sqrt(sum / input.length);
    // Higher gate while Sable speaks, so its own (echo-cancelled) audio doesn't
    // count — only a real, sustained voice cuts in.
    const gate = speaking ? BARGE_RMS : SILENCE_RMS;
    if (rms > gate) {
      voiced = true;
      silenceSamples = 0;
      voicedRun += input.length;
      cur.push(new Float32Array(input));
      // The user has genuinely started talking — signal barge-in once.
      if (!startFired && voicedRun > rate * BARGE_MIN_S) {
        startFired = true;
        onSpeechStart?.();
      }
    } else if (voiced) {
      cur.push(new Float32Array(input));
      silenceSamples += input.length;
      voicedRun = 0;
      if (silenceSamples > rate * SILENCE_HANG_S) endUtterance();
    }
  };

  source.connect(proc);
  proc.connect(ctx.destination); // required to run; proc outputs silence
  onStatus("listening");
  onHeard?.(`engine ready: whisper on ${asrDevice.toUpperCase()} · mic ${Math.round(rate)}Hz`, true);

  const conv: Conversation = {
    stop() {
      active = false;
      try {
        proc.disconnect();
        source.disconnect();
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close();
      } catch {
        /* ignore */
      }
      if (activeConversation === conv) activeConversation = null;
      onStatus("idle");
    },
    suspend() {
      suspended = true;
      cur = [];
      queue.length = 0;
      voiced = false;
      voicedRun = 0;
      startFired = false;
      onStatus("idle");
    },
    resume() {
      suspended = false;
      cur = [];
      voiced = false;
      voicedRun = 0;
      startFired = false;
      onStatus("listening");
    },
    setSpeaking(on: boolean) {
      // Keep the mic live while Sable talks so the user can barge in; just raise
      // the gate and reset any partial capture from the moment speech starts.
      speaking = on;
      if (on) {
        cur = [];
        voiced = false;
        voicedRun = 0;
        startFired = false;
      }
    },
  };

  // Supersede any session that's still live (StrictMode double-mount / a rapid
  // re-toggle) so exactly one mic loop runs at a time.
  activeConversation?.stop();
  activeConversation = conv;
  return conv;
}
