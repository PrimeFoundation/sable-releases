import type { AttentionLevel, TurnState } from "./types.js";

/**
 * The turn-taking state machine. It never plays audio itself — it decides, from the
 * current state and an event's attention level, what the audio/player layer should
 * do. Directed speech always wins the turn; social asides wait for a safe clause
 * boundary; noise and uncertainty change nothing.
 */

/** What the player layer should do in response to a decision. */
export type TurnDirective =
  | "continue" // keep speaking / keep listening
  | "stop_and_listen" // urgent/real interruption — yield now
  | "pause_at_boundary" // suspected takeover — pause at next clause, confirm in silence
  | "insert_aside" // socially-relevant event — speak a brief aside at next boundary
  | "clarify"; // ambiguous but relevant — ask what they meant

export interface TurnDecision {
  state: TurnState;
  directive: TurnDirective;
}

export class TurnStateMachine {
  private state: TurnState = "idle_listening";

  get current(): TurnState {
    return this.state;
  }

  // --- Lifecycle transitions the app drives directly ---
  userStartedSpeaking(): void {
    if (this.state === "idle_listening") this.state = "user_speaking";
  }
  sableStartedThinking(): void {
    this.state = "thinking";
  }
  sableStartedSpeaking(): void {
    this.state = "sable_speaking";
  }
  sableFinished(): void {
    this.state = "idle_listening";
  }
  recovered(): void {
    this.state = "idle_listening";
  }

  /**
   * Route an event (already scored) to a directive, honoring the current state.
   * The heart of "don't cut her off for a sneeze, but do for 'stop'."
   */
  decide(level: AttentionLevel): TurnDecision {
    const speaking = this.state === "sable_speaking" || this.state === "sable_pausing" || this.state === "social_aside_queued";

    switch (level) {
      case "yield_immediately":
        // A clear spoken interruption always wins the turn, from any speaking state.
        this.state = "interrupted";
        return { state: this.state, directive: "stop_and_listen" };

      case "prepare_to_yield":
        if (speaking) {
          this.state = "sable_pausing";
          return { state: this.state, directive: "pause_at_boundary" };
        }
        return { state: this.state, directive: "continue" };

      case "queue_social_aside":
        if (speaking) {
          this.state = "social_aside_queued";
          return { state: this.state, directive: "insert_aside" };
        }
        // Not speaking: the aside can be delivered immediately as a short line.
        return { state: this.state, directive: "insert_aside" };

      case "ask_for_clarification":
        return { state: this.state, directive: "clarify" };

      case "register_silently":
      case "ignore":
      default:
        // Notice, change nothing. If we had paused on suspicion and this resolves to
        // nothing, fall back to speaking so a false alarm resumes cleanly.
        if (this.state === "sable_pausing") this.state = "sable_speaking";
        return { state: this.state, directive: "continue" };
    }
  }
}
