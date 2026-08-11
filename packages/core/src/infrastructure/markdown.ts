/**
 * A tiny, safe Markdown tokenizer — just enough for chat: fenced code blocks and
 * inline code/bold. Deliberately NOT a full parser and NOT HTML: the renderer
 * builds React elements from these tokens, so there is no innerHTML and no
 * injection surface. Framework-agnostic and testable; the React rendering lives
 * in the desktop app.
 */
export type MdBlock = { type: "code"; lang: string; text: string } | { type: "text"; text: string };

export function splitBlocks(md: string): MdBlock[] {
  const blocks: MdBlock[] = [];
  const re = /```([\w+-]*)\n?([\s\S]*?)```/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(md)) !== null) {
    if (m.index > last) blocks.push({ type: "text", text: md.slice(last, m.index) });
    blocks.push({ type: "code", lang: m[1] ?? "", text: (m[2] ?? "").replace(/\n$/, "") });
    last = re.lastIndex;
  }
  if (last < md.length) blocks.push({ type: "text", text: md.slice(last) });
  return blocks.filter((b) => b.type === "code" || b.text.trim() !== "");
}

export type MdSpan = { type: "plain" | "bold" | "code"; text: string };

export function inlineSpans(text: string): MdSpan[] {
  const spans: MdSpan[] = [];
  const re = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) spans.push({ type: "plain", text: text.slice(last, m.index) });
    const tok = m[0];
    if (tok.startsWith("`")) spans.push({ type: "code", text: tok.slice(1, -1) });
    else spans.push({ type: "bold", text: tok.slice(2, -2) });
    last = re.lastIndex;
  }
  if (last < text.length) spans.push({ type: "plain", text: text.slice(last) });
  return spans;
}
