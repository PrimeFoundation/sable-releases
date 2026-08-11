import { describe, it, expect } from "vitest";
import { splitBlocks, inlineSpans } from "../src/infrastructure/markdown.js";

describe("splitBlocks", () => {
  it("separates fenced code from text and captures the language", () => {
    const md = "Here is code:\n```ts\nconst x = 1;\n```\nDone.";
    const blocks = splitBlocks(md);
    expect(blocks).toEqual([
      { type: "text", text: "Here is code:\n" },
      { type: "code", lang: "ts", text: "const x = 1;" },
      { type: "text", text: "\nDone." },
    ]);
  });

  it("handles a code block with no language and drops empty text", () => {
    const blocks = splitBlocks("```\nplain\n```");
    expect(blocks).toEqual([{ type: "code", lang: "", text: "plain" }]);
  });

  it("returns a single text block when there's no code", () => {
    expect(splitBlocks("just words")).toEqual([{ type: "text", text: "just words" }]);
  });
});

describe("inlineSpans", () => {
  it("tokenizes inline code and bold, leaving plain text between", () => {
    expect(inlineSpans("use `npm run dev` and **be careful**")).toEqual([
      { type: "plain", text: "use " },
      { type: "code", text: "npm run dev" },
      { type: "plain", text: " and " },
      { type: "bold", text: "be careful" },
    ]);
  });

  it("returns a single plain span for unformatted text", () => {
    expect(inlineSpans("hello world")).toEqual([{ type: "plain", text: "hello world" }]);
  });
});
