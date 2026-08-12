import type { AttentionLevel, NonverbalKind, PerceptionConfig, SocialAction } from "./types.js";

/**
 * Decides what — if anything — Sable should say about a socially-relevant nonverbal
 * event, and when. It emits an *intent* (kind + tone + a suggested phrasing + a
 * context line), never forcing one hard-coded response, so the dialogue layer can
 * phrase it in Sable's voice. It tracks repetition (repeated coughs → one gentle
 * check-in) and cooldowns (so she doesn't react to every single sneeze).
 *
 * She responds like an attentive person, never like an instrument panel: the intent
 * carries "a light acknowledgement fits here," not "I detected a sneeze."
 */

export interface AsideIntent {
  kind: NonverbalKind | "wellbeing" | "gesture";
  action: SocialAction;
  /** A suggested phrasing in Sable's register; the dialogue layer may re-word it. */
  suggestion: string;
  /** Situation context for the dialogue layer — never surfaced verbatim as instrumentation. */
  context: string;
  tone: "light" | "warm" | "concerned";
}

const REPEAT_WINDOW_MS = 20_000;
const REPEAT_THRESHOLD = 3; // events of one kind within the window → concern

export class SocialPolicy {
  private history: Array<{ kind: NonverbalKind; ts: number }> = [];
  private lastReactionAt = new Map<string, number>();

  /**
   * Given a confident nonverbal event that already reached `queue_social_aside`,
   * decide the social action. `level` below that resolves to no aside.
   */
  decide(
    kind: NonverbalKind,
    level: AttentionLevel,
    cfg: PerceptionConfig,
    now: number,
  ): { action: SocialAction; aside?: AsideIntent } {
    this.history.push({ kind, ts: now });
    this.history = this.history.filter((h) => now - h.ts <= REPEAT_WINDOW_MS);

    if (level !== "queue_social_aside") return { action: "register_silently" };
    if (cfg.eventReactions[kind] === false) return { action: "register_silently" };

    const recentSame = this.history.filter((h) => h.kind === kind).length;
    const repeated = recentSame >= REPEAT_THRESHOLD;

    // Cooldown: don't react to the same kind again too soon (unless it escalated to
    // a repeated pattern worth a single check-in).
    const last = this.lastReactionAt.get(kind) ?? -Infinity;
    const onCooldown = now - last < cfg.reactionCooldownMs;

    const intent = this.intentFor(kind, repeated, cfg);
    if (!intent) return { action: "register_silently" };

    // A repeated-pattern wellbeing check-in bypasses the per-event cooldown ONCE,
    // guarded by its own cooldown key so it can't repeat either.
    if (intent.kind === "wellbeing") {
      const lastWell = this.lastReactionAt.get("wellbeing") ?? -Infinity;
      if (now - lastWell < cfg.reactionCooldownMs || !cfg.wellbeingCheckins) {
        return { action: "register_silently" };
      }
      this.lastReactionAt.set("wellbeing", now);
      this.lastReactionAt.set(kind, now);
      return { action: intent.action, aside: intent };
    }

    if (onCooldown) return { action: "register_silently" };
    this.lastReactionAt.set(kind, now);
    return { action: intent.action, aside: intent };
  }

  private intentFor(kind: NonverbalKind, repeated: boolean, cfg: PerceptionConfig): AsideIntent | null {
    const warm = cfg.care === "attentive" ? "concerned" : cfg.care === "reserved" ? "light" : "warm";
    switch (kind) {
      case "sneeze":
        if (repeated) {
          return { kind: "wellbeing", action: "brief_check_in", suggestion: "Bless you. You alright?", context: "the user has sneezed several times", tone: "concerned" };
        }
        return { kind: "sneeze", action: "acknowledge_after_sentence", suggestion: "Bless you.", context: "the user just sneezed once", tone: "light" };
      case "cough":
        // A single cough is usually just registered; a rough repeated pattern earns
        // at most one non-alarmist check-in.
        if (repeated) {
          return { kind: "wellbeing", action: "brief_check_in", suggestion: "You okay? That sounded rough.", context: "the user has coughed several times", tone: "concerned" };
        }
        return null;
      case "distress":
        return { kind: "wellbeing", action: "brief_check_in", suggestion: "You okay?", context: "a possible distress sound", tone: warm === "light" ? "warm" : "concerned" };
      case "laugh":
      case "sigh":
      case "yawn":
      case "throat_clear":
      case "hiccup":
      case "unknown_human":
      default:
        // Positive/neutral events: register as feedback, comment only if it clearly
        // improves the moment — which the dialogue layer decides, not a fixed aside.
        return null;
    }
  }

  reset(): void {
    this.history = [];
    this.lastReactionAt.clear();
  }
}
