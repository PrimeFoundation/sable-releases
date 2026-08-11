import { useState, type ReactNode } from "react";
import { splitBlocks, inlineSpans } from "@sable/core";

/** Render inline spans (plain / **bold** / `code`) for one line of text. */
function Inline({ text }: { text: string }): ReactNode {
  return inlineSpans(text).map((s, i) => {
    if (s.type === "code") return <code className="md-code" key={i}>{s.text}</code>;
    if (s.type === "bold") return <strong key={i}>{s.text}</strong>;
    return <span key={i}>{s.text}</span>;
  });
}

function CodeBlock({ lang, text }: { lang: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      /* clipboard blocked — ignore */
    }
  };
  return (
    <div className="md-codeblock">
      <div className="md-codebar">
        <span className="md-lang mono">{lang || "code"}</span>
        <button className="md-copy" onClick={copy}>{copied ? "copied" : "copy"}</button>
      </div>
      <pre>
        <code>{text}</code>
      </pre>
    </div>
  );
}

/** A text block: lines rendered as paragraphs with inline formatting. */
function TextBlock({ text }: { text: string }) {
  const lines = text.replace(/\n{3,}/g, "\n\n").split("\n");
  return (
    <>
      {lines.map((line, i) =>
        line.trim() === "" ? (
          <span key={i} className="md-break" />
        ) : (
          <p key={i} className="md-line">
            <Inline text={line} />
          </p>
        ),
      )}
    </>
  );
}

/** Renders a message body as light Markdown: fenced code + inline code/bold. */
export function MessageContent({ text }: { text: string }) {
  return (
    <div className="md">
      {splitBlocks(text).map((b, i) =>
        b.type === "code" ? <CodeBlock key={i} lang={b.lang} text={b.text} /> : <TextBlock key={i} text={b.text} />,
      )}
    </div>
  );
}
