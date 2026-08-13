import {
  BACKCHANNELS,
  STOP_WORDS,
  type AttentionLevel,
  type NonverbalKind,
  type PerceptionConfig,
  type PerceptionEvent,
} from "./types.js";

/**
 * Turns a fused perception event into an attention score + level. This is where
 * "attention, not surveillance" is enforced: her own audio and low-confidence or
 * environmental events resolve to `ignore`; only clear, relevant, well-timed events
 * climb toward yielding or a social aside. Audio is primary for speech; vision may
 * raise or lower confidence but never overrides a clear spoken command.
 */

export interface AttentionResult {
  score: number;
  level: AttentionLevel;
  reason: string;
}

/** True if the text is a bare stop/urgent command. */
export function isStopWord(text: string | undefined): boolean {
  if (!text) return false;
  const t = text.trim().toLowerCase().replace(/[.!?,]+$/g, "");
  return STOP_WORDS.some((w) => t === w || t.startsWith(w + " ") || t === "sable " + w);
}

/** True if the text is a short backchannel (feedback, not a turn grab). */
export function isBackchannel(text: string | undefined): boolean {
  if (!text) return false;
  const t = text.trim().toLowerCase().replace(/[.!?,]+$/g, "");
  if (t.split(/\s+/).length > 3) return false;
  return BACKCHANNELS.includes(t);
}

// Onomatopoeia that ASR transcribes for a nonverbal sound. A sneeze reaches the
// transcript path as a *word* ("achoo") rather than through the YAMNet sound
// classifier, so without this it would be sent to the model as a user turn and
// answered literally (e.g. read as distress). Matched on a punctuation-stripped,
// separator-collapsed form so "ah-choo", "at choo", "Achoo!!" all land the same.
const VERBAL_NONVERBAL: Array<[RegExp, NonverbalKind]> = [
  // achoo / atchoo / ahchoo / achew / atishoo, optionally repeated ("achoo achoo").
  [/^(a[ht]{0,3}(choo+|chew+)|atishoo+)+$/, "sneeze"],
];

/**
 * When a nonverbal sound arrives as text (ASR heard "achoo"), map it to the
 * matching {@link NonverbalKind} so it's handled as that event — a light "Bless
 * you", not a turn for the model. Returns null for ordinary speech. Only short,
 * bare utterances qualify, so it never swallows a real sentence.
 */
export function verbalNonverbal(text: string | undefined): NonverbalKind | null {
  if (!text) return null;
  const t = text.trim().toLowerCase().replace(/[.!?,]+$/g, "");
  if (!t || t.split(/\s+/).length > 3) return null;
  const compact = t.replace(/[\s_-]/g, "");
  for (const [re, kind] of VERBAL_NONVERBAL) {
    if (re.test(compact)) return kind;
  }
  return null;
}

const REACTIVITY_BIAS: Record<PerceptionConfig["reactivity"], number> = {
  quiet: -0.2,
  natural: 0,
  expressive: 0.15,
};

export function scoreAttention(ev: PerceptionEvent, cfg: PerceptionConfig): AttentionResult {
  const a = ev.audio;

  // 1. Sable must NEVER react to her own output audio.
  if (a?.fromPlayback) return { score: 0, level: "ignore", reason: "own playback (echo)" };

  // 2. Environmental noise is ignored outright — never loudness-as-intent.
  if (a?.class === "environmental_noise") return { score: 0, level: "ignore", reason: "environmental noise" };

  // 3. Urgent stop/interrupt commands take the fast path (audio is primary; a clear
  //    spoken command can't be overridden by vision).
  if (a?.class === "urgent_command" || isStopWord(a?.text)) {
    return { score: 1, level: "yield_immediately", reason: "urgent/stop command" };
  }

  // 4. Backchannels are feedback, not turn-grabs — caught before directed-speech
  //    logic so a short "mm-hm" mislabeled as speech never triggers a yield.
  if (a?.class === "backchannel" || isBackchannel(a?.text)) {
    return { score: 0.2, level: "register_silently", reason: "backchannel feedback" };
  }

  // 5. Directed speech — a real, sustained utterance addressed to Sable wins the turn.
  if (a?.class === "directed_speech") {
    const sustained = (a.durationMs ?? 0) >= cfg.minSpeechMs;
    const confident = a.confidence >= cfg.speechConfidence;
    if (sustained && confident) return { score: 0.95, level: "yield_immediately", reason: "directed speech" };
    if (confident) return { score: 0.7, level: "prepare_to_yield", reason: "likely directed speech" };
    return { score: 0.4, level: "register_silently", reason: "unconfirmed speech" };
  }

  // 6. Human nonverbal (sneeze/cough/laugh…): a candidate social aside, but only if
  //    confident enough and the owner hasn't opted this event out. Cross-modal
  //    agreement (seen + heard) raises confidence.
  if (a?.class === "human_nonverbal" && a.nonverbal) {
    if (cfg.eventReactions[a.nonverbal] === false) {
      return { score: 0.1, level: "register_silently", reason: `${a.nonverbal} (owner opted out)` };
    }
    const conf = Math.max(a.confidence, ev.crossModalConfidence || 0);
    const bias = REACTIVITY_BIAS[cfg.reactivity];
    if (conf + bias >= cfg.soundEventConfidence) {
      return { score: 0.6 + bias, level: "queue_social_aside", reason: `${a.nonverbal} (confident)` };
    }
    // Below threshold: notice it, say nothing (the quiet default).
    return { score: 0.2, level: "register_silently", reason: `${a.nonverbal} (below threshold)` };
  }

  // 7. Background speech and everything ambiguous default to quiet observation.
  if (a?.class === "background_speech") return { score: 0.1, level: "register_silently", reason: "background speech" };
  return { score: 0, level: "ignore", reason: "ambiguous / uncertain" };
}
