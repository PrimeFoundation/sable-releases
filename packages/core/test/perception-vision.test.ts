import { describe, it, expect, beforeEach } from "vitest";
import { PerceptionEngine, eyesCapabilities, DEFAULT_PERCEPTION_CONFIG, type VisionEvent } from "../src/perception/index.js";

const T0 = 2_000_000;
const v = (kind: VisionEvent["kind"], confidence = 0.85): VisionEvent => ({ kind, confidence, ts: T0 });

describe("eyesCapabilities", () => {
  it("[test 1] off is a true hard-off: no capture, no peripheral, no foveal", () => {
    const c = eyesCapabilities("off");
    expect(c.captureActive).toBe(false);
    expect(c.peripheral).toBe(false);
    expect(c.fovealOnTrigger).toBe(false);
    expect(c.frameRateHint).toBe(0);
  });
  it("[test 2] on_demand keeps the camera off until a triggered look", () => {
    const c = eyesCapabilities("on_demand");
    expect(c.captureActive).toBe(false);
    expect(c.fovealOnTrigger).toBe(true);
  });
  it("[test 3] passive runs low-rate peripheral only, no continuous foveal", () => {
    const c = eyesCapabilities("passive");
    expect(c.captureActive).toBe(true);
    expect(c.peripheral).toBe(true);
    expect(c.fovealOnTrigger).toBe(false);
    expect(c.frameRateHint).toBeLessThanOrEqual(5);
  });
  it("active runs the highest peripheral rate + triggered foveal", () => {
    expect(eyesCapabilities("active").frameRateHint).toBeGreaterThan(eyesCapabilities("conversation").frameRateHint);
  });
});

describe("Vision cues never override; gestures gated by settings", () => {
  let eng: PerceptionEngine;
  beforeEach(() => {
    eng = new PerceptionEngine();
    eng.sableStartedSpeaking();
  });

  it("[test 7] a raised hand during a long response pauses at the boundary (not a cut-off)", () => {
    const d = eng.observeVision(v("hand_raised"));
    expect(d.directive).toBe("pause_at_boundary");
    expect(d.state).toBe("sable_pausing");
  });

  it("a raised hand while idle just registers — it does not silence anything", () => {
    const idle = new PerceptionEngine();
    const d = idle.observeVision(v("hand_raised"));
    expect(d.directive).toBe("continue");
  });

  it("[test 8] a head shake while explaining offers a correction, without assuming why", () => {
    const d = eng.observeVision(v("head_shake"));
    expect(d.directive).toBe("clarify");
    expect(d.aside?.suggestion.toLowerCase()).toContain("correct");
    expect(d.aside?.context).toMatch(/shook/);
  });

  it("[#31] does not repeat the correction aside within the cooldown", () => {
    const first = eng.observeVision({ kind: "head_shake", confidence: 0.85, ts: T0 });
    expect(first.directive).toBe("clarify");
    expect(first.aside?.suggestion.toLowerCase()).toContain("correct");
    // A second shake moments later must NOT re-fire the spoken aside — notice, say nothing.
    const soon = eng.observeVision({ kind: "head_shake", confidence: 0.85, ts: T0 + 3_000 });
    expect(soon.directive).toBe("continue");
    expect(soon.aside).toBeUndefined();
    expect(eng.state()).toBe("sable_speaking");
  });

  it("[#31] offers the correction again once the cooldown elapses", () => {
    eng.observeVision({ kind: "head_shake", confidence: 0.85, ts: T0 });
    const later = eng.observeVision({
      kind: "head_shake",
      confidence: 0.85,
      ts: T0 + DEFAULT_PERCEPTION_CONFIG.reactionCooldownMs + 1,
    });
    expect(later.directive).toBe("clarify");
    expect(later.aside?.suggestion.toLowerCase()).toContain("correct");
  });

  it("a nod is positive feedback: keep talking, maybe be concise", () => {
    const d = eng.observeVision(v("head_nod"));
    expect(d.directive).toBe("continue");
    expect(d.hint).toBe("be_concise");
    expect(eng.state()).toBe("sable_speaking");
  });

  it("looking away does NOT pause by default", () => {
    const d = eng.observeVision(v("looking_away"));
    expect(d.directive).toBe("continue");
  });

  it("looking away CAN pause when the owner opts in", () => {
    eng.setConfig({ lookAwayPauses: true });
    const d = eng.observeVision(v("looking_away"));
    expect(d.directive).toBe("pause_at_boundary");
  });

  it("with gesture support off, a raised hand and shake are ignored", () => {
    eng.setConfig({ gestureSupport: false });
    expect(eng.observeVision(v("hand_raised")).directive).toBe("continue");
    expect(eng.observeVision(v("head_shake")).directive).toBe("continue");
  });

  it("[test 12] low visual confidence / multiple people make no confident claim", () => {
    expect(eng.observeVision(v("visual_confidence_low", 0.2)).directive).toBe("continue");
    expect(eng.observeVision(v("multiple_people")).attention.level).toBe("register_silently");
  });

  it("a clear spoken command still wins over a vision cue", () => {
    eng.observeVision(v("head_nod")); // vision says 'keep going'
    const d = eng.observe({ class: "urgent_command", text: "stop", confidence: 0.95, ts: T0 + 100 });
    expect(d.directive).toBe("stop_and_listen");
  });
});
