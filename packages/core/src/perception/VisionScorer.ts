import type { AttentionLevel, PerceptionConfig, TurnState, VisionEvent } from "./types.js";
import type { AsideIntent } from "./SocialPolicy.js";

/**
 * Scores a standalone peripheral-vision event. Vision produces CUES, never facts
 * about intent, and it can NEVER by itself override a clear spoken command:
 *  - a raised hand with no speech QUEUES a possible interruption (pause at a
 *    boundary), it does not silence Sable;
 *  - a nod is mild positive feedback (keep going, maybe be more concise);
 *  - a head shake, only while Sable is explaining, invites a gentle correction;
 *  - looking away does NOT pause by default (that's an opt-in assumption);
 *  - camera-only mouth motion is not a spoken command.
 * Every gesture path is gated by the owner's settings.
 */

export interface VisionResult {
  level: AttentionLevel;
  reason: string;
  /** For head-shake / offer-correction, a suggested (re-wordable) line. */
  aside?: AsideIntent;
  /** A soft hint the dialogue layer may honor (e.g. shorten the remaining answer). */
  hint?: "be_concise";
}

export function scoreVisionEvent(ev: VisionEvent, cfg: PerceptionConfig, state: TurnState): VisionResult {
  const speaking = state === "sable_speaking" || state === "sable_pausing" || state === "social_aside_queued";
  const gesturesOn = cfg.gestureSupport;

  switch (ev.kind) {
    case "stop_gesture":
      // A stop gesture alone queues a yield at the boundary; paired with speech it
      // becomes urgent via audio fusion, not here.
      if (!gesturesOn) return { level: "register_silently", reason: "stop gesture (gestures off)" };
      return { level: "prepare_to_yield", reason: "stop gesture (queued)" };

    case "hand_raised":
      if (gesturesOn && cfg.handRaisedCanPause && speaking) {
        return { level: "prepare_to_yield", reason: "hand raised during speech (queued)" };
      }
      return { level: "register_silently", reason: "hand raised (noted)" };

    case "head_nod":
      if (gesturesOn && cfg.headGesturesInfluence && speaking) {
        return { level: "register_silently", reason: "nod (positive; be concise)", hint: "be_concise" };
      }
      return { level: "register_silently", reason: "nod (noted)" };

    case "head_shake":
      if (gesturesOn && cfg.headGesturesInfluence && speaking) {
        return {
          level: "ask_for_clarification",
          reason: "head shake during explanation",
          aside: {
            kind: "gesture",
            action: "yield_and_listen",
            suggestion: "Want to correct me?",
            context: "the user shook their head while Sable was explaining",
            tone: "warm",
          },
        };
      }
      return { level: "register_silently", reason: "head shake (noted)" };

    case "looking_away":
      if (cfg.lookAwayPauses && speaking) return { level: "prepare_to_yield", reason: "looking away (opt-in pause)" };
      return { level: "register_silently", reason: "looking away (default: no pause)" };

    case "thumbs_up":
      return { level: "register_silently", reason: "thumbs up (positive)" };

    // Presence / quality cues: notice, never act on their own.
    case "user_absent":
    case "multiple_people":
    case "visual_confidence_low":
    case "face_occluded":
    case "mouth_motion":
    case "user_present":
    case "face_visible":
    case "looking_toward":
    case "scene_changed":
    default:
      return { level: "register_silently", reason: ev.kind };
  }
}
