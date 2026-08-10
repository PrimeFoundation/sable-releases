/**
 * Voice for Sable — text-to-speech (Sable speaks) and speech-to-text (you talk).
 * Built on the platform Web Speech APIs, which live in the renderer:
 *  - speechSynthesis (TTS) works in Electron via the OS voices.
 *  - SpeechRecognition (STT) is best-effort; absent in some Electron builds, in
 *    which case the mic simply stays disabled. This module is the seam a local
 *    Whisper/native STT can replace later without touching the UI.
 */

export function isTTSAvailable(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

/** Speak text aloud. Cancels anything currently being spoken. */
export function speak(text: string, opts: { rate?: number; onEnd?: () => void } = {}): void {
  if (!isTTSAvailable()) return;
  const clean = text.replace(/[`*_#>|]/g, "").replace(/\s+/g, " ").trim();
  if (!clean) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(clean.slice(0, 4000));
  u.rate = opts.rate ?? 1.02;
  u.pitch = 1;
  // Prefer a calm English voice if one is available.
  const voices = window.speechSynthesis.getVoices();
  const preferred =
    voices.find((v) => /en(-|_)?(GB|US)/i.test(v.lang) && /daniel|male|google|david/i.test(v.name)) ??
    voices.find((v) => v.lang.toLowerCase().startsWith("en"));
  if (preferred) u.voice = preferred;
  u.onend = () => opts.onEnd?.();
  window.speechSynthesis.speak(u);
}

export function stopSpeaking(): void {
  if (isTTSAvailable()) window.speechSynthesis.cancel();
}

export function isSpeaking(): boolean {
  return isTTSAvailable() && window.speechSynthesis.speaking;
}

type SR = typeof window & {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
}

export function isSTTAvailable(): boolean {
  const w = window as SR;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export interface Listener {
  stop(): void;
}

export interface Conversation {
  stop(): void;
  suspend(): void;
  resume(): void;
}

/**
 * Hands-free listening loop: continuous recognition that fires onFinal for each
 * completed utterance and auto-restarts. suspend()/resume() let the caller mute
 * it while Sable is speaking so it doesn't hear itself. Returns null when no
 * speech engine is available (e.g. some Electron builds — a local Whisper STT
 * would slot in here).
 */
export function startConversation(onFinal: (text: string) => void): Conversation | null {
  const w = window as SR;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) return null;

  let active = true;
  let suspended = false;
  const rec = new Ctor() as SpeechRecognitionLike & { resultIndex?: number };
  rec.lang = "en-US";
  rec.interimResults = true;
  rec.continuous = true;

  rec.onresult = (e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }>; resultIndex?: number }) => {
    const res = e.results;
    for (let i = e.resultIndex ?? 0; i < res.length; i++) {
      const r = res[i]!;
      if ((r as { isFinal?: boolean }).isFinal) {
        const t = r[0]!.transcript.trim();
        if (t && !suspended) onFinal(t);
      }
    }
  };
  rec.onend = () => {
    if (active && !suspended) {
      try {
        rec.start();
      } catch {
        /* already started */
      }
    }
  };
  rec.onerror = () => {};
  try {
    rec.start();
  } catch {
    /* ignore */
  }

  return {
    stop() {
      active = false;
      try {
        rec.stop();
      } catch {
        /* ignore */
      }
    },
    suspend() {
      suspended = true;
      try {
        rec.stop();
      } catch {
        /* ignore */
      }
    },
    resume() {
      if (!active) return;
      suspended = false;
      try {
        rec.start();
      } catch {
        /* ignore */
      }
    },
  };
}

/** Start listening; streams interim text via onText, calls onEnd when done. */
export function listen(onText: (text: string, final: boolean) => void, onEnd?: () => void): Listener | null {
  const w = window as SR;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.lang = "en-US";
  rec.interimResults = true;
  rec.continuous = false;
  rec.onresult = (e) => {
    let text = "";
    for (let i = 0; i < e.results.length; i++) text += e.results[i]![0]!.transcript;
    onText(text, false);
  };
  rec.onend = () => onEnd?.();
  rec.onerror = () => onEnd?.();
  rec.start();
  return { stop: () => rec.stop() };
}
