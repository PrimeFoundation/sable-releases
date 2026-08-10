import { useEffect, useRef, useState } from "react";
import type { Conversation, Message, SystemStatus } from "@sable/core";

interface Props {
  conversation: Conversation | undefined;
  messages: Message[];
  status: SystemStatus | null;
  sending: boolean;
  streaming: { messageId: string; content: string } | null;
  onSend: (text: string) => void;
}

const SUGGESTIONS = [
  "Who are you?",
  "Explain your architecture",
  "Run a system status check",
  "What can you do later?",
];

export function Workspace({ conversation, messages, status, sending, streaming, onSend }: Props) {
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, sending, streaming]);

  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`;
  }, [draft]);

  const submit = () => {
    if (!draft.trim() || sending) return;
    onSend(draft);
    setDraft("");
  };

  const state = status?.core.state ?? "demo";
  const connLabel =
    state === "connected" ? "CONNECTED" : state === "offline" ? "OFFLINE" : "DEMO MODE";
  const connDot = state === "connected" ? "ok" : state === "offline" ? "err" : "warn";

  return (
    <main className="workspace">
      <header className="ws-header">
        <span className="ws-title">{conversation?.title ?? "Sable"}</span>
        <span className="ws-conn">
          <span className={`dot ${connDot} pulse`} />
          {connLabel}
        </span>
      </header>

      <div className="messages" ref={scrollRef}>
        {messages.length === 0 ? (
          <div className="empty">
            <div className="glyph" />
            <h2>Sable is online</h2>
            <p>
              You're talking to Sable's demo intelligence. The reasoning is simulated, but the
              orchestrator, memory, tools, agents, and event bus around it are real — and ready for a
              live model.
            </p>
            <div className="suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s} className="suggestion" onClick={() => onSend(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="messages-inner">
            {messages.map((m) => (
              <MessageBubble key={m.id} message={m} />
            ))}
            {(sending || streaming) && (
              <div className="msg">
                <div className="avatar sable">S</div>
                <div className="msg-body">
                  <div className="msg-role">SABLE</div>
                  {streaming && streaming.content ? (
                    <div className="msg-content">
                      {streaming.content}
                      <span className="cursor" />
                    </div>
                  ) : (
                    <div className="typing">
                      <span />
                      <span />
                      <span />
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="composer">
        <div className="composer-inner">
          <textarea
            ref={taRef}
            rows={1}
            placeholder="Message Sable…"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <button className="icon-btn" title="Voice input (coming soon)" disabled>
            🎙
          </button>
          <button className="icon-btn send-btn" onClick={submit} disabled={!draft.trim() || sending} title="Send">
            ↑
          </button>
        </div>
        <div className="composer-hint">
          <span>Enter to send · Shift+Enter for newline</span>
          <span>{status?.model.label ?? "Demo / Mock"}</span>
        </div>
      </div>
    </main>
  );
}

function MessageBubble({ message }: { message: Message }) {
  const isUser = message.role === "user";
  const meta = message.metadata;
  const tools = meta?.toolActivity ?? [];
  return (
    <div className={`msg${meta?.error ? " error" : ""}`}>
      <div className={`avatar ${isUser ? "user" : "sable"}`}>{isUser ? "YOU" : "S"}</div>
      <div className="msg-body">
        <div className="msg-role">
          {isUser ? "YOU" : "SABLE"}
          {!isUser && meta?.demo && <span className="tag demo">DEMO</span>}
          {!isUser && meta?.latencyMs != null && <span className="tag">{meta.latencyMs}ms</span>}
        </div>
        <div className="msg-content">{message.content}</div>
        {tools.map((t, i) => (
          <div key={i} className="tool-chip">
            ⚙ {t.tool} · {t.status}
          </div>
        ))}
      </div>
    </div>
  );
}
