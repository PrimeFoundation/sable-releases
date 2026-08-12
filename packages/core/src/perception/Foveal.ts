/**
 * Foveal (deliberate) vision — the decision side of Sable's event-triggered visual
 * understanding. The heavy local vision-language model lives in the renderer; this
 * module decides WHEN to look and whether a captured frame is even usable. Every
 * visual answer must account for freshness and quality: a stale, dark, blurred, or
 * occluded frame earns "let me get a clearer view," never a confident guess.
 */

export type VisualQuestionKind = "object" | "text" | "scene" | "face";

export interface VisualQuestion {
  visual: boolean;
  kind: VisualQuestionKind;
}

const VISUAL_PATTERNS: Array<[RegExp, VisualQuestionKind]> = [
  [/read (this|the|it|that|my)|what does (this|it|that|the label|the sign)|what'?s written/i, "text"],
  [/on my face|something on my face|how do i look|do i look/i, "face"],
  [/what (am i|are you|do you) (holding|see(ing)?|looking at)|what'?s (this|that|in my hand)|which (one|item)|hold(ing)? up|what color|identify this/i, "object"],
  [/look at (this|that|my|the)|can you see|do you see|what'?s (going on|happening)|look at my screen|check this out/i, "scene"],
];

/** Classify whether a message is asking Sable to actually look at something. */
export function detectVisualQuestion(text: string): VisualQuestion {
  for (const [re, kind] of VISUAL_PATTERNS) {
    if (re.test(text)) return { visual: true, kind };
  }
  return { visual: false, kind: "scene" };
}

export interface FrameQuality {
  /** Mean luminance 0..1. */
  brightness: number;
  /** A sharpness proxy 0..1 (higher = crisper); low = blur. */
  sharpness: number;
  /** Age of the frame in ms at answer time. */
  ageMs: number;
  /** Face/subject occluded or not clearly framed. */
  occluded?: boolean;
}

export interface QualityVerdict {
  ok: boolean;
  reason?: string;
  /** A natural line to ask for a better view, when not ok. */
  ask?: string;
}

export const FOVEAL_LIMITS = {
  minBrightness: 0.12,
  maxBrightness: 0.97,
  minSharpness: 0.15,
  maxAgeMs: 1500,
};

/** Decide whether a captured frame is good enough to answer from. */
export function assessFrameQuality(q: FrameQuality): QualityVerdict {
  if (q.ageMs > FOVEAL_LIMITS.maxAgeMs) return { ok: false, reason: "stale frame", ask: "Give me a fresh look — hold it up again?" };
  if (q.occluded) return { ok: false, reason: "occluded", ask: "It's partly blocked — can you move it into view?" };
  if (q.brightness < FOVEAL_LIMITS.minBrightness) return { ok: false, reason: "too dark", ask: "It's too dark to make out — can you add some light?" };
  if (q.brightness > FOVEAL_LIMITS.maxBrightness) return { ok: false, reason: "washed out", ask: "It's washed out — try angling away from the light?" };
  if (q.sharpness < FOVEAL_LIMITS.minSharpness) return { ok: false, reason: "blurred", ask: "That's a bit blurry — hold it steady for a second?" };
  return { ok: true };
}
