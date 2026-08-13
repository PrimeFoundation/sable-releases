import { describe, it, expect, beforeEach } from "vitest";
import {
  PerceptionEngine,
  scoreAttention,
  verbalNonverbal,
  DEFAULT_PERCEPTION_CONFIG,
  type AudioEvent,
  type PerceptionEvent,
} from "../src/perception/index.js";

const T0 = 1_000_000;

function audio(partial: Partial<AudioEvent>): AudioEvent {
  return { class: "ambiguous", confidence: 0.9, ts: T0, ...partial };
}

function pe(a: AudioEvent): PerceptionEvent {
  return {
    eventType: a.nonverbal ?? a.class,
    ts: a.ts,
    audio: a,
    crossModalConfidence: a.confidence,
    currentState: "sable_speaking",
    userTurnLikelihood: 0,
    socialRelevance: 0,
  };
}

describe("verbalNonverbal (#30 — ASR transcribes a sneeze as 'achoo')", () => {
  it("recognizes sneeze onomatopoeia across spellings and separators", () => {
    for (const s of ["achoo", "Achoo!", "atchoo", "ah-choo", "ahchoo", "achew", "atishoo", "ACHOO!!", "achoo achoo"]) {
      expect(verbalNonverbal(s)).toBe("sneeze");
    }
  });

  it("does not misfire on ordinary speech or empty input", () => {
    for (const s of ["", "  ", "a", "chew", "choose a color", "what is the achoo protocol", "hello there"]) {
      expect(verbalNonverbal(s)).toBeNull();
    }
  });

  it("[#30] a transcribed sneeze routes to a 'Bless you' aside, not a model turn", () => {
    const kind = verbalNonverbal("Achoo!");
    expect(kind).toBe("sneeze");
    const eng = new PerceptionEngine();
    eng.sableStartedSpeaking();
    const d = eng.observe(audio({ class: "human_nonverbal", nonverbal: kind!, confidence: 0.9, ts: T0 }));
    expect(d.aside?.suggestion.toLowerCase()).toContain("bless you");
  });
});

describe("AttentionScorer", () => {
  const cfg = DEFAULT_PERCEPTION_CONFIG;

  it("[test 13] never reacts to Sable's own playback audio", () => {
    const r = scoreAttention(pe(audio({ class: "human_nonverbal", nonverbal: "sneeze", confidence: 0.95, fromPlayback: true })), cfg);
    expect(r.level).toBe("ignore");
  });

  it("[test 11] ignores environmental noise (keyboard, taps, room)", () => {
    expect(scoreAttention(pe(audio({ class: "environmental_noise", confidence: 0.99 })), cfg).level).toBe("ignore");
  });

  it("[test 4] a stop word yields immediately", () => {
    expect(scoreAttention(pe(audio({ class: "directed_speech", text: "stop", confidence: 0.9, durationMs: 300 })), cfg).level).toBe("yield_immediately");
    expect(scoreAttention(pe(audio({ class: "ambiguous", text: "wait" })), cfg).level).toBe("yield_immediately");
  });

  it("[test 5] sustained confident directed speech yields immediately", () => {
    const r = scoreAttention(pe(audio({ class: "directed_speech", text: "actually can you explain that differently", confidence: 0.8, durationMs: 900 })), cfg);
    expect(r.level).toBe("yield_immediately");
  });

  it("[test 6] a backchannel registers silently (does not take the turn)", () => {
    expect(scoreAttention(pe(audio({ class: "backchannel", text: "yeah", confidence: 0.9 })), cfg).level).toBe("register_silently");
    expect(scoreAttention(pe(audio({ class: "directed_speech", text: "mm-hm", confidence: 0.9, durationMs: 200 })), cfg).level).toBe("register_silently");
  });

  it("a confident sneeze queues a social aside (not a yield)", () => {
    expect(scoreAttention(pe(audio({ class: "human_nonverbal", nonverbal: "sneeze", confidence: 0.9 })), cfg).level).toBe("queue_social_aside");
  });

  it("a low-confidence nonverbal event is noticed but stays silent", () => {
    expect(scoreAttention(pe(audio({ class: "human_nonverbal", nonverbal: "sneeze", confidence: 0.4 })), cfg).level).toBe("register_silently");
  });

  it("vision corroboration lifts a borderline nonverbal over threshold", () => {
    const ev = pe(audio({ class: "human_nonverbal", nonverbal: "cough", confidence: 0.55 }));
    ev.crossModalConfidence = 0.85; // heard + seen (hand-to-face)
    expect(scoreAttention(ev, cfg).level).toBe("queue_social_aside");
  });

  it("owner opt-out silences a specific event", () => {
    const r = scoreAttention(pe(audio({ class: "human_nonverbal", nonverbal: "sneeze", confidence: 0.95 })), { ...cfg, eventReactions: { sneeze: false } });
    expect(r.level).toBe("register_silently");
  });
});

describe("PerceptionEngine turn-taking", () => {
  let eng: PerceptionEngine;
  beforeEach(() => {
    eng = new PerceptionEngine();
    eng.sableStartedSpeaking();
  });

  it("[test 4] 'stop' during speech → stop_and_listen, state interrupted", () => {
    const d = eng.observe(audio({ class: "urgent_command", text: "stop", confidence: 0.9, durationMs: 250, ts: T0 }));
    expect(d.directive).toBe("stop_and_listen");
    expect(d.state).toBe("interrupted");
  });

  it("[test 5] a new question mid-speech → yields", () => {
    const d = eng.observe(audio({ class: "directed_speech", text: "wait what about the other approach", confidence: 0.82, durationMs: 1100, ts: T0 }));
    expect(d.directive).toBe("stop_and_listen");
  });

  it("[test 6] 'yeah' backchannel → continue, still speaking", () => {
    const d = eng.observe(audio({ class: "backchannel", text: "yeah", confidence: 0.9, ts: T0 }));
    expect(d.directive).toBe("continue");
    expect(eng.state()).toBe("sable_speaking");
  });

  it("[test 9] one sneeze → insert a 'Bless you' aside after the sentence, no cut-off", () => {
    const d = eng.observe(audio({ class: "human_nonverbal", nonverbal: "sneeze", confidence: 0.9, ts: T0 }));
    expect(d.directive).toBe("insert_aside");
    expect(d.state).toBe("social_aside_queued");
    expect(d.aside?.suggestion.toLowerCase()).toContain("bless you");
    expect(d.aside?.action).toBe("acknowledge_after_sentence");
  });

  it("[test 11] keyboard/environmental noise → continue, unchanged", () => {
    const d = eng.observe(audio({ class: "environmental_noise", confidence: 0.99, ts: T0 }));
    expect(d.directive).toBe("continue");
    expect(eng.state()).toBe("sable_speaking");
  });

  it("[test 13] Sable's own audio never produces a reaction", () => {
    const d = eng.observe(audio({ class: "human_nonverbal", nonverbal: "laugh", confidence: 0.95, fromPlayback: true, ts: T0 }));
    expect(d.directive).toBe("continue");
    expect(d.aside).toBeUndefined();
  });

  it("cooldown: a second sneeze soon after does not re-trigger an aside", () => {
    const first = eng.observe(audio({ class: "human_nonverbal", nonverbal: "sneeze", confidence: 0.9, ts: T0 }));
    expect(first.aside).toBeDefined();
    const second = eng.observe(audio({ class: "human_nonverbal", nonverbal: "sneeze", confidence: 0.9, ts: T0 + 2000 }));
    // Within cooldown and not yet a repeated-pattern check-in → silent.
    expect(second.aside).toBeUndefined();
    expect(second.directive).toBe("continue");
  });

  it("[test 10] repeated coughing → at most one gentle wellbeing check-in", () => {
    const outs = [0, 1500, 3000, 4500].map((dt) =>
      eng.observe(audio({ class: "human_nonverbal", nonverbal: "cough", confidence: 0.85, ts: T0 + dt })),
    );
    const checkins = outs.filter((o) => o.aside?.kind === "wellbeing");
    expect(checkins.length).toBe(1);
    expect(checkins[0]!.aside!.suggestion.toLowerCase()).toMatch(/okay|alright|rough/);
    // A single early cough is not alarmist — it produced no aside.
    expect(outs[0]!.aside).toBeUndefined();
  });

  it("a real interruption still wins even after a queued aside", () => {
    eng.observe(audio({ class: "human_nonverbal", nonverbal: "sneeze", confidence: 0.9, ts: T0 }));
    const d = eng.observe(audio({ class: "urgent_command", text: "stop", confidence: 0.95, ts: T0 + 500 }));
    expect(d.directive).toBe("stop_and_listen");
    expect(d.state).toBe("interrupted");
  });
});
