import { describe, it, expect } from "vitest";
import { conversationToMarkdown, buildDataExport } from "../src/infrastructure/export.js";
import type { Conversation, Message } from "@sable/shared";

const conv: Conversation = { id: "c1", title: "Planning", createdAt: 1, updatedAt: 2, messageCount: 2 };
const msgs: Message[] = [
  { id: "m1", conversationId: "c1", role: "user", content: "Hello there", createdAt: 1 },
  { id: "m2", conversationId: "c1", role: "assistant", content: "Hi — how can I help?", createdAt: 2 },
];

describe("conversationToMarkdown", () => {
  it("renders titled, role-labeled markdown", () => {
    const md = conversationToMarkdown(conv, msgs);
    expect(md).toContain("# Planning");
    expect(md).toContain("**You**");
    expect(md).toContain("Hello there");
    expect(md).toContain("**Sable**");
    expect(md).toContain("Hi — how can I help?");
  });
});

describe("buildDataExport", () => {
  it("bundles conversations + memories with a version and timestamp", () => {
    const exp = buildDataExport([{ conversation: conv, messages: msgs }], [
      { id: "x", text: "likes tea", category: "preference", visibility: "private", profileId: "owner", createdAt: 1, source: "reflection", lastSeenAt: 1, strength: 1 },
    ]);
    expect(exp.version).toBe(1);
    expect(exp.conversations).toHaveLength(1);
    expect(exp.memories[0]!.text).toBe("likes tea");
    expect(typeof exp.exportedAt).toBe("string");
  });
});
