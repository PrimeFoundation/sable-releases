/**
 * Renderer side of the local neural voice. Synthesis happens in the main process
 * (see electron/tts.ts); here we just play the returned WAV and expose the same
 * pause/resume/stop controls the browser engine has, so barge-in works the same
 * way regardless of which voice is active.
 */

export interface PiperStatus {
  engine: "piper";
  available: boolean;
  voice?: string;
  dir: string;
  detail?: string;
  /** Number of speakers in the model (>1 → speaker selection applies). */
  speakers?: number;
}

let cached: PiperStatus | null = null;
let audio: HTMLAudioElement | null = null;
let objectUrl: string | null = null;

/** Query (and cache) whether the local Piper voice is installed and ready. */
export async function refreshPiperStatus(): Promise<PiperStatus | null> {
  const tts = window.sableNative?.tts;
  if (!tts) return (cached = null);
  try {
    cached = (await tts.status()) as PiperStatus;
  } catch {
    cached = null;
  }
  return cached;
}

/** The last known status, without a round-trip. Null until refreshed / if no bridge. */
export function piperStatus(): PiperStatus | null {
  return cached;
}
export function isPiperReady(): boolean {
  return cached?.available === true && !!window.sableNative?.tts;
}

function cleanup(): void {
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }
  audio = null;
}

function wavBlob(base64: string): Blob {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: "audio/wav" });
}

/**
 * Speak via Piper. `onEnd` fires when playback finishes (or is stopped). `onFail`
 * fires if synthesis/playback never gets off the ground, so the caller can fall
 * back to the browser voice — distinct from a normal end so we never double-speak.
 */
export interface VoiceParams {
  rate?: number;
  speaker?: number;
  noiseScale?: number;
  noiseW?: number;
  sentenceSilence?: number;
}

export function piperSpeak(
  text: string,
  opts: VoiceParams & { onEnd?: () => void; onFail?: () => void } = {},
): void {
  const tts = window.sableNative?.tts;
  if (!tts) return opts.onFail?.();
  stopPiper();
  tts
    .synthesize(text, {
      rate: opts.rate,
      speaker: opts.speaker,
      noiseScale: opts.noiseScale,
      noiseW: opts.noiseW,
      sentenceSilence: opts.sentenceSilence,
    })
    .then((res) => {
      if (!res.ok || !res.wav) return opts.onFail?.();
      objectUrl = URL.createObjectURL(wavBlob(res.wav));
      const el = new Audio(objectUrl);
      audio = el;
      const finish = () => {
        if (audio === el) cleanup();
        opts.onEnd?.();
      };
      el.onended = finish;
      el.onerror = finish;
      el.play().catch(() => {
        // Autoplay/playback refused before any audio — treat as a start failure.
        if (audio === el) cleanup();
        opts.onFail?.();
      });
    })
    .catch(() => opts.onFail?.());
}

export function pausePiper(): void {
  if (audio && !audio.paused) audio.pause();
}
export function resumePiper(): void {
  if (audio && audio.paused) void audio.play().catch(() => {});
}
export function stopPiper(): void {
  if (audio) {
    audio.onended = null;
    audio.onerror = null;
    try {
      audio.pause();
    } catch {
      /* ignore */
    }
    cleanup();
  }
}
export function isPiperSpeaking(): boolean {
  return !!audio && !audio.paused && !audio.ended;
}
