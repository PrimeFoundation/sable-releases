import { scoreAttention, type AttentionResult } from "./AttentionScorer.js";
import { SocialPolicy, type AsideIntent } from "./SocialPolicy.js";
import { TurnStateMachine, type TurnDirective } from "./TurnStateMachine.js";
import { scoreVisionEvent } from "./VisionScorer.js";
import {
  DEFAULT_PERCEPTION_CONFIG,
  type AudioEvent,
  type PerceptionConfig,
  type PerceptionEvent,
  type TurnState,
  type VisionCue,
  type VisionEvent,
} from "./types.js";

/**
 * The perception bus + decision core. The renderer feeds it observed audio events
 * (and, in Phase 2, vision cues); it fuses them, scores attention, runs the turn
 * state machine, and — for socially-relevant nonverbal events — consults the social
 * policy. It returns a single decision the player layer acts on. Audio and vision
 * never trigger speech independently: they are fused HERE first.
 */

export interface PerceptionDecision {
  state: TurnState;
  directive: TurnDirective;
  attention: AttentionResult;
  aside?: AsideIntent;
  event: PerceptionEvent;
  /** Soft hint from a vision cue (e.g. shorten the remaining answer on a nod). */
  hint?: "be_concise";
}

/** Noisy-OR fusion: two independent cues agreeing raise combined confidence. */
function fuseConfidence(audioConf: number, vision?: VisionCue): number {
  if (!vision) return audioConf;
  // Only corroborating motion counts toward agreement (hand-to-face, head motion).
  const agrees = vision.handToFaceMotion || vision.headMotion || vision.stopGesture || vision.handRaised;
  if (!agrees) return audioConf;
  return 1 - (1 - audioConf) * (1 - vision.confidence);
}

export class PerceptionEngine {
  private cfg: PerceptionConfig;
  private fsm = new TurnStateMachine();
  private policy = new SocialPolicy();
  /** Last time each kind of *spoken* vision aside fired — its own cooldown. */
  private lastVisionAsideAt = new Map<string, number>();

  constructor(cfg?: Partial<PerceptionConfig>) {
    this.cfg = { ...DEFAULT_PERCEPTION_CONFIG, ...cfg };
  }

  config(): PerceptionConfig {
    return this.cfg;
  }
  setConfig(patch: Partial<PerceptionConfig>): PerceptionConfig {
    this.cfg = { ...this.cfg, ...patch };
    return this.cfg;
  }
  state(): TurnState {
    return this.fsm.current;
  }

  // Lifecycle passthroughs the app drives.
  sableStartedSpeaking(): void {
    this.fsm.sableStartedSpeaking();
  }
  sableStartedThinking(): void {
    this.fsm.sableStartedThinking();
  }
  sableFinished(): void {
    this.fsm.sableFinished();
  }
  userStartedSpeaking(): void {
    this.fsm.userStartedSpeaking();
  }

  /** Observe one audio event (optionally corroborated by a vision cue). */
  observe(audio: AudioEvent, vision?: VisionCue, now = audio.ts): PerceptionDecision {
    const crossModalConfidence = fuseConfidence(audio.confidence, vision);
    const event: PerceptionEvent = {
      eventType: audio.nonverbal ?? audio.class,
      ts: audio.ts,
      audio,
      vision,
      crossModalConfidence,
      currentState: this.fsm.current,
      userTurnLikelihood:
        audio.class === "directed_speech" ? 0.9 : audio.class === "urgent_command" ? 0.95 : audio.class === "backchannel" ? 0.1 : 0.05,
      socialRelevance: audio.class === "human_nonverbal" ? 0.7 : 0,
    };

    const attention = scoreAttention(event, this.cfg);
    let decision = this.fsm.decide(attention.level);
    let aside: AsideIntent | undefined;

    // A queued social aside must clear the social policy (cooldowns, opt-outs,
    // repetition). If it doesn't, downgrade to silent registration — notice, say nothing.
    if (attention.level === "queue_social_aside" && audio.nonverbal) {
      const social = this.policy.decide(audio.nonverbal, attention.level, this.cfg, now);
      if (social.aside) {
        aside = social.aside;
      } else {
        decision = { state: this.fsm.current, directive: "continue" };
      }
    }

    return { state: decision.state, directive: decision.directive, attention, aside, event };
  }

  /**
   * Observe a standalone peripheral-vision event (Phase 2). Vision is a cue: it can
   * queue a yield or invite a correction, but never overrides a clear spoken command.
   */
  observeVision(v: VisionEvent): PerceptionDecision {
    const result = scoreVisionEvent(v, this.cfg, this.fsm.current);
    const decision = this.fsm.decide(result.level);
    let directive = decision.directive;
    let aside = result.aside;

    // Vision asides are *spoken* ("Want to correct me?"), and a sustained head
    // shake re-scores every frame — without a cooldown Sable would repeat the
    // same aside several times in a row (issue #31). Like the audio path, an
    // aside that's still on cooldown is downgraded to a silent "continue":
    // notice, say nothing. Keyed by aside kind so distinct asides don't share one.
    if (aside && (directive === "clarify" || directive === "insert_aside")) {
      const last = this.lastVisionAsideAt.get(aside.kind) ?? -Infinity;
      if (v.ts - last < this.cfg.reactionCooldownMs) {
        aside = undefined;
        directive = "continue";
      } else {
        this.lastVisionAsideAt.set(aside.kind, v.ts);
      }
    }

    const event: PerceptionEvent = {
      eventType: v.kind,
      ts: v.ts,
      vision: { confidence: v.confidence },
      crossModalConfidence: v.confidence,
      currentState: this.fsm.current,
      userTurnLikelihood: result.level === "prepare_to_yield" ? 0.5 : 0.1,
      socialRelevance: 0.3,
    };
    return {
      state: decision.state,
      directive,
      attention: { score: result.level === "ignore" ? 0 : 0.5, level: result.level, reason: result.reason },
      aside,
      event,
      hint: result.hint,
    };
  }

  reset(): void {
    this.policy.reset();
    this.lastVisionAsideAt.clear();
  }
}
