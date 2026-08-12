import { describe, it, expect } from "vitest";
import { detectVisualQuestion, assessFrameQuality, FOVEAL_LIMITS } from "../src/perception/index.js";

describe("detectVisualQuestion", () => {
  it("recognizes object questions", () => {
    expect(detectVisualQuestion("what am I holding?").visual).toBe(true);
    expect(detectVisualQuestion("what's this in my hand").kind).toBe("object");
    expect(detectVisualQuestion("which item did I point at").visual).toBe(true);
  });
  it("recognizes read/text, scene, and face questions", () => {
    expect(detectVisualQuestion("read this label").kind).toBe("text");
    expect(detectVisualQuestion("can you see this?").kind).toBe("scene");
    expect(detectVisualQuestion("look at my screen").visual).toBe(true);
    expect(detectVisualQuestion("do I have something on my face?").kind).toBe("face");
  });
  it("does not treat ordinary conversation as a visual question", () => {
    expect(detectVisualQuestion("what do you think about the plan?").visual).toBe(false);
    expect(detectVisualQuestion("tell me a joke").visual).toBe(false);
    expect(detectVisualQuestion("what time is it").visual).toBe(false);
  });
});

describe("assessFrameQuality — ask for a clearer view instead of guessing", () => {
  const good = { brightness: 0.5, sharpness: 0.6, ageMs: 200 };
  it("accepts a fresh, well-lit, sharp frame", () => {
    expect(assessFrameQuality(good).ok).toBe(true);
  });
  it("rejects a stale frame", () => {
    const v = assessFrameQuality({ ...good, ageMs: FOVEAL_LIMITS.maxAgeMs + 1 });
    expect(v.ok).toBe(false);
    expect(v.ask).toBeTruthy();
    expect(v.reason).toBe("stale frame");
  });
  it("rejects a dark frame", () => {
    expect(assessFrameQuality({ ...good, brightness: 0.05 }).reason).toBe("too dark");
  });
  it("rejects a blurred frame", () => {
    expect(assessFrameQuality({ ...good, sharpness: 0.05 }).reason).toBe("blurred");
  });
  it("rejects an occluded subject", () => {
    expect(assessFrameQuality({ ...good, occluded: true }).reason).toBe("occluded");
  });
});
