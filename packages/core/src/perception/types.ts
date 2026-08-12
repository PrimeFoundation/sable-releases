/**
 * Perception — the provider-agnostic decision core for Sable's socially-intelligent
 * hearing (Phase 1: audio). Capture, VAD, ASR, and sound-event models live in the
 * renderer behind interfaces; THIS layer is the brain: it fuses events, scores
 * attention, runs the turn-taking state machine, and decides social responses.
 *
 * Principle: attention, not surveillance. The default for uncertainty is to stay
 * quiet. Sable notices far more than she says.
 */

/** High-level classification of an audio event. */
export type AudioClass =
  | "directed_speech"
  | "background_speech"
  | "backchannel"
  | "urgent_command"
  | "human_nonverbal"
  | "environmental_noise"
  | "ambiguous";

/** Specific human nonverbal events we try to recognize (high-confidence only). */
export type NonverbalKind =
  | "sneeze"
  | "cough"
  | "laugh"
  | "sigh"
  | "yawn"
  | "throat_clear"
  | "hiccup"
  | "distress"
  | "unknown_human";

/** Conversation states for turn-taking. */
export type TurnState =
  | "idle_listening"
  | "user_speaking"
  | "thinking"
  | "sable_speaking"
  | "sable_pausing"
  | "social_aside_queued"
  | "interrupted"
  | "recovery";

/** Attention levels an event can resolve to (ascending engagement). */
export type AttentionLevel =
  | "ignore"
  | "register_silently"
  | "queue_social_aside"
  | "prepare_to_yield"
  | "yield_immediately"
  | "ask_for_clarification";

/** What the social policy may choose to do about a relevant event. */
export type SocialAction =
  | "ignore"
  | "register_silently"
  | "acknowledge_after_clause"
  | "acknowledge_after_sentence"
  | "brief_check_in"
  | "yield_and_listen";

/** An observed audio event (from VAD/ASR/sound-event providers). */
export interface AudioEvent {
  class: AudioClass;
  /** Present when class === "human_nonverbal". */
  nonverbal?: NonverbalKind;
  /** Provider confidence in [0,1]. */
  confidence: number;
  /** Transcript text, when speech. */
  text?: string;
  /** Duration of the event in ms, when known. */
  durationMs?: number;
  /** True if this event overlaps Sable's own playback window (echo suspicion). */
  fromPlayback?: boolean;
  ts: number;
}

/** Optional visual corroboration (Phase 2 fills this; Phase 1 leaves it undefined). */
export interface VisionCue {
  handToFaceMotion?: boolean;
  headMotion?: boolean;
  handRaised?: boolean;
  stopGesture?: boolean;
  nod?: boolean;
  shake?: boolean;
  lookingToward?: boolean;
  mouthMotion?: boolean;
  confidence: number;
}

/** A fused multimodal event on the perception bus. */
export interface PerceptionEvent {
  eventType: string;
  ts: number;
  audio?: AudioEvent;
  vision?: VisionCue;
  crossModalConfidence: number;
  currentState: TurnState;
  userTurnLikelihood: number;
  socialRelevance: number;
  nextSafeBoundaryMs?: number;
}

/** Owner-tunable reactivity. */
export type ReactivityLevel = "quiet" | "natural" | "expressive";
export type CareLevel = "reserved" | "warm" | "attentive";

export interface PerceptionConfig {
  reactivity: ReactivityLevel;
  care: CareLevel;
  /** Minimum ASR/VAD confidence to treat speech as directed. */
  speechConfidence: number;
  /** Minimum sustained speech (ms) before interrupting normal playback. */
  minSpeechMs: number;
  /** Delay before acting on a suspected interruption (ms). */
  interruptionDelayMs: number;
  /** Minimum confidence for a nonverbal sound-event to be actionable. */
  soundEventConfidence: number;
  /** Cooldown between social reactions of the same kind (ms). */
  reactionCooldownMs: number;
  /** Per-nonverbal opt-outs, e.g. { sneeze: false } to never comment on sneezes. */
  eventReactions: Partial<Record<NonverbalKind, boolean>>;
  /** Allow gentle wellbeing check-ins on repeated distressful events. */
  wellbeingCheckins: boolean;
}

export const DEFAULT_PERCEPTION_CONFIG: PerceptionConfig = {
  reactivity: "natural",
  care: "warm",
  speechConfidence: 0.6,
  minSpeechMs: 350,
  interruptionDelayMs: 220,
  soundEventConfidence: 0.7,
  reactionCooldownMs: 15_000,
  eventReactions: {},
  wellbeingCheckins: true,
};

/** Stop/urgent words that get a faster interruption path. */
export const STOP_WORDS = ["stop", "wait", "hold on", "hang on", "pause", "shut up", "quiet", "enough"];

/** Short backchannels that should NOT take the turn. */
export const BACKCHANNELS = ["yeah", "yep", "yes", "right", "ok", "okay", "mm", "mhm", "mm-hm", "uh huh", "uh-huh", "sure", "got it", "nice", "cool", "haha", "i see"];
