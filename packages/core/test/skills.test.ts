import { describe, it, expect } from "vitest";
import { parseSkillMarkdown } from "../src/skills/Skill.js";
import { SkillRegistry } from "../src/skills/SkillRegistry.js";

const KARPATHY = `---
name: karpathy-guidelines
description: Behavioral guidelines to reduce common LLM coding mistakes. Use when writing, reviewing, or refactoring code.
---
# Karpathy Guidelines
Think before coding. Keep it simple. Make surgical changes.`;

const AGENT = `---
name: Frontend Developer
description: Expert frontend developer specializing in React, UI implementation, and performance.
emoji: 🖥️
color: cyan
---
You are Frontend Developer, an expert in modern web UI.`;

describe("parseSkillMarkdown", () => {
  it("parses frontmatter and body", () => {
    const s = parseSkillMarkdown(KARPATHY);
    expect(s?.name).toBe("karpathy-guidelines");
    expect(s?.description).toMatch(/coding mistakes/);
    expect(s?.instructions).toMatch(/surgical changes/i);
  });
  it("captures optional metadata and returns null without a name", () => {
    const s = parseSkillMarkdown(AGENT);
    expect(s?.emoji).toBe("🖥️");
    expect(s?.color).toBe("cyan");
    expect(parseSkillMarkdown("no frontmatter here")).toBeNull();
  });
});

describe("SkillRegistry matching", () => {
  function reg() {
    const r = new SkillRegistry();
    r.load([{ raw: KARPATHY }, { raw: AGENT }]);
    return r;
  }

  it("loads skills", () => {
    expect(reg().count()).toBe(2);
  });

  it("matches relevant skills by keyword overlap", () => {
    const names = reg()
      .match("help me refactor this code and review it")
      .map((s) => s.name);
    expect(names).toContain("karpathy-guidelines");
  });

  it("matches a specialist persona for its domain", () => {
    const names = reg()
      .match("build a react frontend with good performance")
      .map((s) => s.name);
    expect(names).toContain("Frontend Developer");
  });

  it("returns nothing for unrelated requests", () => {
    expect(reg().match("what is the weather today").length).toBe(0);
  });
});
