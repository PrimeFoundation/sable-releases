/**
 * Renderer side of the local neural voice. Synthesis happens in the main process
 * (Supertonic 3 primary, Kokoro-82M fallback — see electron/voice/*); here we chunk
 * the reply into clauses and STREAM: synthesize the first clause, start playing it
 * immediately, and synthesize later clauses while the current one plays. That keeps
 * perceived latency low — Sable starts talking as soon as the first clause is ready.
 * Exposes the same pause/resume/stop controls the browser engine has, so barge-in
 * works the same way regardless of which voice is active.
 */

export interface PiperStatus {
  engine: string;
  available: boolean;
  voice?: string;
  dir: string;
  detail?: string;
  speakers?: number;
  health?: {
    available: boolean;
    primary: string;
    active: string | null;
    engines: { id: string; ready: boolean; voices: string[]; detail?: string }[];
    config: Record<string, unknown>;
  };
}

export interface VoiceParams {
  voice?: string;
  speed?: number;
}

let cached: PiperStatus | null = null;
let audio: HTMLAudioElement | null = null;
let objectUrl: string | null = null;
// Monotonic token: bumping it invalidates any in-flight stream (stop/new speak).
let streamToken = 0;
// A brief social aside ("Bless you.") to slip in at the next clause boundary while
// Sable is mid-utterance — set by the perception layer, consumed by the stream loop.
let pendingAside: string | null = null;
let currentVoice: VoiceParams = {};
// Selected audio-output device (speaker/headset). "" = system default.
let outputSinkId = "";

/** Route Sable's spoken audio to a specific output device (e.g. external speakers). */
export function setAudioOutput(deviceId: string): void {
  outputSinkId = deviceId || "";
}

async function applySink(el: HTMLAudioElement): Promise<void> {
  const withSink = el as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
  if (outputSinkId && typeof withSink.setSinkId === "function") {
    try {
      await withSink.setSinkId(outputSinkId);
    } catch {
      /* device gone — fall back to default silently */
    }
  }
}

/**
 * Queue a short social aside to be spoken at the next safe clause boundary of the
 * current utterance (finish the clause → say the aside → resume). If Sable isn't
 * speaking, it's spoken immediately as its own short line.
 */
export function queueAside(text: string): void {
  const t = text.trim();
  if (!t) return;
  if (isPiperSpeaking() || audio) {
    pendingAside = t; // slip in at the next boundary
  } else {
    piperSpeak(t, currentVoice); // nothing playing — say it now
  }
}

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
 * Split text into speakable clauses for streaming. Breaks on sentence and clause
 * punctuation, keeps the punctuation, and merges fragments shorter than a floor so
 * we never synthesize a stray word. The first clause is intentionally allowed to be
 * short so playback can start fast.
 */
export function clauseChunks(text: string, minLen = 18): string[] {
  const clean = text.replace(/```[\s\S]*?```/g, " ").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const parts = clean.match(/[^.!?;:,]+[.!?;:,]?/g) ?? [clean];
  const out: string[] = [];
  let buf = "";
  for (const raw of parts) {
    const p = raw.trim();
    if (!p) continue;
    buf = buf ? `${buf} ${p}` : p;
    // Flush once we have a full sentence, or enough length for a natural clause.
    const endsSentence = /[.!?]$/.test(p);
    if (endsSentence || buf.length >= minLen) {
      out.push(buf);
      buf = "";
    }
  }
  if (buf) out.push(buf);
  return out;
}

/** Play one base64 WAV to completion; resolves when it ends (or is invalidated). */
function playWav(base64: string, token: number): Promise<void> {
  return new Promise((resolve) => {
    if (token !== streamToken) return resolve();
    objectUrl = URL.createObjectURL(wavBlob(base64));
    const el = new Audio(objectUrl);
    audio = el;
    const finish = () => {
      if (audio === el) cleanup();
      resolve();
    };
    el.onended = finish;
    el.onerror = finish;
    void applySink(el).finally(() => el.play().catch(() => finish()));
  });
}

/**
 * Speak via the neural engine, streaming clause by clause. `onEnd` fires when the
 * whole utterance finishes (or is stopped). `onFail` fires only if the very first
 * clause never synthesizes, so the caller can fall back to the browser voice without
 * double-speaking.
 */
export function piperSpeak(
  text: string,
  opts: VoiceParams & { onEnd?: () => void; onFail?: () => void } = {},
): void {
  const tts = window.sableNative?.tts;
  if (!tts) return opts.onFail?.();
  stopPiper();
  const token = ++streamToken;
  currentVoice = { voice: opts.voice, speed: opts.speed };
  const chunks = clauseChunks(text);
  if (chunks.length === 0) return opts.onEnd?.();

  const synth = (t: string) => tts.synthesize(t, { voice: opts.voice, speed: opts.speed });

  void (async () => {
    // Prefetch one clause ahead: hold the promise for the next chunk while this plays.
    let next = synth(chunks[0]!);
    let firstStarted = false;
    for (let i = 0; i < chunks.length; i++) {
      if (token !== streamToken) return; // stopped / superseded
      let res: { ok: boolean; wav?: string } | undefined;
      try {
        res = await next;
      } catch {
        res = undefined;
      }
      // Kick off the next synth immediately so it overlaps playback.
      if (i + 1 < chunks.length) next = synth(chunks[i + 1]!);
      if (token !== streamToken) return;
      if (!res?.ok || !res.wav) {
        // First clause failed outright → let the caller fall back to browser voice.
        if (!firstStarted) return opts.onFail?.();
        continue; // mid-stream hiccup: skip this clause, keep going
      }
      firstStarted = true;
      await playWav(res.wav, token);
      // Safe boundary reached: if a social aside was queued (e.g. "Bless you."),
      // speak it here — after the current clause — then resume the remaining chunks.
      if (token === streamToken && pendingAside) {
        const aside = pendingAside;
        pendingAside = null;
        try {
          const ar = await synth(aside);
          if (token === streamToken && ar?.ok && ar.wav) await playWav(ar.wav, token);
        } catch {
          /* aside is best-effort — never let it break the main utterance */
        }
      }
    }
    if (token === streamToken) opts.onEnd?.();
  })();
}

export function pausePiper(): void {
  if (audio && !audio.paused) audio.pause();
}
export function resumePiper(): void {
  if (audio && audio.paused) void audio.play().catch(() => {});
}
export function stopPiper(): void {
  streamToken++; // invalidate any in-flight stream
  pendingAside = null; // a yield/stop cancels any queued aside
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
