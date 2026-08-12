/**
 * Voice for Sable — text-to-speech (Sable speaks) and speech-to-text (you talk).
 * Built on the platform Web Speech APIs, which live in the renderer:
 *  - speechSynthesis (TTS) works in Electron via the OS voices.
 *  - SpeechRecognition (STT) is best-effort; absent in some Electron builds, in
 *    which case the mic simply stays disabled. This module is the seam a local
 *    Whisper/native STT can replace later without touching the UI.
 */

import {
  piperSpeak,
  isPiperReady,
  pausePiper,
  resumePiper,
  stopPiper,
  isPiperSpeaking,
  refreshPiperStatus,
} from "./piper";

export { piperStatus, queueAside, setAudioOutput } from "./piper";
export type { PiperStatus } from "./piper";

// Probe the local neural voice once at startup so the first `speak()` can use it.
if (typeof window !== "undefined" && window.sableNative?.tts) void refreshPiperStatus();

export function isTTSAvailable(): boolean {
  // A voice exists if EITHER the local neural engine is ready or the browser can speak.
  return isPiperReady() || (typeof window !== "undefined" && "speechSynthesis" in window);
}

// Voices load asynchronously on some platforms — warm up the browser engine.
if (typeof window !== "undefined" && "speechSynthesis" in window) {
  window.speechSynthesis.getVoices();
  window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices();
}

// Sable presents feminine. Prefer a warm female English voice; the specific
// names cover Windows (Zira/Hazel/Aria), macOS (Samantha/Ava), and Edge/Chrome.
const FEMININE =
  /aria|jenny|zira|hazel|samantha|ava|allison|susan|linda|catherine|serena|fiona|tessa|karen|moira|heera|female|natasha|clara|libby|sonia|michelle/i;

function pickVoice(): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices();
  const en = voices.filter((v) => v.lang.toLowerCase().startsWith("en"));
  return (
    en.find((v) => FEMININE.test(v.name)) ??
    en.find((v) => /google us english/i.test(v.name)) ??
    en[0] ??
    voices[0]
  );
}

function isBrowserTTSAvailable(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

/**
 * Speak text aloud. Prefers the local neural voice (Piper); if it isn't ready or
 * fails to start, falls back to the browser voice. Always calls onEnd (even on
 * error) so callers — chiefly the mic gate — never stall.
 */
export function speak(
  text: string,
  opts: { voice?: string; speed?: number; onEnd?: () => void } = {},
): void {
  // Prefer the neural engine whenever the native bridge exists — NOT gated on a
  // cached status flag, which can go stale (HMR, load ordering) and wrongly force
  // the robotic browser voice. piperSpeak falls back on any real failure, so trying
  // is safe. (The bridge routes Supertonic→Kokoro; the browser voice is only the
  // ultimate last resort, never Piper.)
  if (typeof window !== "undefined" && window.sableNative?.tts) {
    piperSpeak(text, {
      voice: opts.voice,
      speed: opts.speed,
      onEnd: opts.onEnd,
      // Neural synth couldn't start — fall back to the browser voice for this turn.
      onFail: () => browserSpeak(text, { rate: opts.speed, onEnd: opts.onEnd }),
    });
    return;
  }
  browserSpeak(text, { rate: opts.speed, onEnd: opts.onEnd });
}

/** Speak via the platform speechSynthesis (fallback engine). */
function browserSpeak(text: string, opts: { rate?: number; onEnd?: () => void } = {}): void {
  if (!isBrowserTTSAvailable()) {
    opts.onEnd?.();
    return;
  }
  const clean = text.replace(/[`*_#>|]/g, "").replace(/\s+/g, " ").trim();
  if (!clean) {
    opts.onEnd?.();
    return;
  }
  const synth = window.speechSynthesis;
  if (synth.speaking || synth.pending) synth.cancel();
  const u = new SpeechSynthesisUtterance(clean.slice(0, 4000));
  u.rate = opts.rate ?? 1.02;
  u.pitch = 1;
  const voice = pickVoice();
  if (voice) u.voice = voice;
  let done = false;
  let poll: ReturnType<typeof setInterval> | undefined;
  const finish = () => {
    if (done) return;
    done = true;
    if (poll) clearInterval(poll);
    opts.onEnd?.();
  };
  u.onend = finish;
  u.onerror = finish;
  synth.speak(u);
  // Watchdog: Electron/Chromium sometimes drops the 'end' event, which would
  // leave callers stuck "speaking" forever (and, for voice, the mic gate raised
  // so it looks dead). Poll the queue and finish when synthesis is truly idle.
  // While paused (barge-in confirmation) `speaking` stays true, so we won't fire.
  const started = performance.now();
  poll = setInterval(() => {
    if (performance.now() - started < 500) return; // let it start
    if (!synth.speaking && !synth.pending) finish();
  }, 200);
}

export function stopSpeaking(): void {
  stopPiper();
  if (isBrowserTTSAvailable()) window.speechSynthesis.cancel();
}

/**
 * Pause/resume mid-utterance — the core of echo-robust barge-in. On a suspected
 * interruption we pause (Sable goes instantly silent), confirm in the quiet, then
 * either cancel for real or resume where we left off. Works regardless of whether
 * the device has hardware echo cancellation.
 */
export function pauseSpeaking(): void {
  pausePiper();
  if (isBrowserTTSAvailable() && window.speechSynthesis.speaking) window.speechSynthesis.pause();
}
export function resumeSpeaking(): void {
  resumePiper();
  if (isBrowserTTSAvailable() && window.speechSynthesis.paused) window.speechSynthesis.resume();
}

export function isSpeaking(): boolean {
  return isPiperSpeaking() || (isBrowserTTSAvailable() && window.speechSynthesis.speaking);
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
  /** Tell the loop Sable is speaking so it can listen for barge-in instead of muting. */
  setSpeaking(on: boolean): void;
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
    setSpeaking(on: boolean) {
      // The Web Speech fallback has no echo handling, so keep the old behavior:
      // mute while Sable speaks, listen again after. (Whisper does true barge-in.)
      if (on) this.suspend();
      else this.resume();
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
