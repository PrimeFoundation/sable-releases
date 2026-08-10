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

const SILENCE_RMS = 0.008; // below this = silence
const SILENCE_HANG_S = 0.7; // silence this long ends an utterance
const MIN_UTTERANCE_S = 0.35; // ignore blips shorter than this

export async function startWhisperConversation(
  onFinal: (text: string) => void,
  onStatus: (s: STTStatus) => void,
): Promise<Conversation | null> {
  if (!isWhisperSupported()) return null;
  onStatus("loading");

  let transcriber: (audio: Float32Array) => Promise<{ text: string }>;
  try {
    const { pipeline, env } = await import("@xenova/transformers");
    env.allowLocalModels = false;
    env.useBrowserCache = true;
    const asr = (await pipeline("automatic-speech-recognition", "Xenova/whisper-tiny.en")) as unknown as (
      a: Float32Array,
      o?: Record<string, unknown>,
    ) => Promise<{ text: string }>;
    transcriber = (audio) => asr(audio, { chunk_length_s: 30 });
  } catch {
    onStatus("error");
    return null;
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    onStatus("error");
    return null;
  }

  const AudioCtx = window.AudioContext || (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext!;
  const ctx = new AudioCtx({ sampleRate: 16000 });
  const rate = ctx.sampleRate;
  const source = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(4096, 1, 1);

  let active = true;
  let suspended = false;
  let busy = false;
  let voiced = false;
  let silenceSamples = 0;
  let chunks: Float32Array[] = [];

  const finalize = async () => {
    const captured = chunks;
    const total = captured.reduce((n, c) => n + c.length, 0);
    chunks = [];
    voiced = false;
    silenceSamples = 0;
    if (busy || total < rate * MIN_UTTERANCE_S) return;
    busy = true;
    onStatus("transcribing");
    const audio = new Float32Array(total);
    let o = 0;
    for (const c of captured) {
      audio.set(c, o);
      o += c.length;
    }
    try {
      const out = await transcriber(audio);
      const t = (out.text || "").trim();
      if (t && !/^[\[(]?\s*(blank_audio|inaudible|music|silence|\.)\s*[\])]?$/i.test(t)) onFinal(t);
    } catch {
      /* skip this utterance */
    }
    busy = false;
    onStatus(active && !suspended ? "listening" : "idle");
  };

  proc.onaudioprocess = (e) => {
    if (!active || suspended || busy) return;
    const input = e.inputBuffer.getChannelData(0);
    let sum = 0;
    for (let i = 0; i < input.length; i++) sum += input[i]! * input[i]!;
    const rms = Math.sqrt(sum / input.length);
    if (rms > SILENCE_RMS) {
      voiced = true;
      silenceSamples = 0;
      chunks.push(new Float32Array(input));
    } else if (voiced) {
      chunks.push(new Float32Array(input));
      silenceSamples += input.length;
      if (silenceSamples > rate * SILENCE_HANG_S) void finalize();
    }
  };

  source.connect(proc);
  proc.connect(ctx.destination); // required to run; proc outputs silence
  onStatus("listening");

  return {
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
      onStatus("idle");
    },
    suspend() {
      suspended = true;
      chunks = [];
      voiced = false;
      onStatus("idle");
    },
    resume() {
      suspended = false;
      chunks = [];
      voiced = false;
      onStatus("listening");
    },
  };
}
