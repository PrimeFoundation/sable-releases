import { useEffect, useRef, useState } from "react";
import type { Conversation, Message, SystemStatus } from "@sable/core";
import { Composer } from "../components/Composer";
import { MessageContent } from "../components/MessageContent";

interface Props {
  conversation: Conversation | undefined;
  messages: Message[];
  streaming: { messageId: string; content: string } | null;
  sending: boolean;
  status: SystemStatus | null;
  onSend: (text: string) => void;
  onDelete: (id: string) => void;
  onExit: () => void;
  onCaptureScreen?: () => void;
  onCaptureCamera?: () => void;
  screenAttached?: boolean;
  onClearScreen?: () => void;
}

export function SessionView({
  conversation,
  messages,
  streaming,
  sending,
  status,
  onSend,
  onDelete,
  onExit,
  onCaptureScreen,
  onCaptureCamera,
  screenAttached,
  onClearScreen,
}: Props) {
  const [draft, setDraft] = useState("");
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, streaming, sending]);

  return (
    <>
      <header className="work-head">
        <button className="head-back" title="Back to Chats" onClick={onExit}>‹ Chats</button>
        <span className="title">{conversation?.title ?? "New chat"}</span>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10 }}>
          <button className="btn" onClick={onExit} title="Start a new chat">+ New chat</button>
          {conversation && (
            <button className="head-del" title="Delete this chat" onClick={() => onDelete(conversation.id)}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13" />
              </svg>
            </button>
          )}
        </div>
      </header>

      <div className="work-body" ref={bodyRef}>
        <div className="thread">
          {messages.map((m) => (
            <Turn key={m.id} message={m} />
          ))}
          {(sending || streaming) && (
            <div className="turn sable">
              <div className="turn-role">
                <span className="dot err" /> SABLE
              </div>
              {streaming && streaming.content ? (
                <div className="turn-text">
                  <MessageContent text={streaming.content} />
                  <span className="caret" />
                </div>
              ) : (
                <div className="dots">
                  <span />
                  <span />
                  <span />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="session-foot">
        <div className="session-foot-inner">
          <Composer
            value={draft}
            onValue={setDraft}
            onSubmit={(t) => {
              onSend(t);
              setDraft("");
            }}
            disabled={sending}
            autoFocus
            onCaptureScreen={onCaptureScreen}
            onCaptureCamera={onCaptureCamera}
            screenAttached={screenAttached}
            onClearScreen={onClearScreen}
          />
          <div className="composer-meta">
            <span>Enter to send · Shift+Enter for newline</span>
            <span>{status?.model.demo ? "Demo / Mock" : status?.model.model ?? ""}</span>
          </div>
        </div>
      </div>
    </>
  );
}

function Turn({ message }: { message: Message }) {
  const isUser = message.role === "user";
  const meta = message.metadata;
  const tools = meta?.toolActivity ?? [];
  return (
    <div className={`turn ${isUser ? "user" : "sable"}${meta?.error ? " err" : ""}`}>
      <div className="turn-role">
        {!isUser && <span className="dot err" />}
        {isUser ? "USER" : "SABLE"}
        {!isUser && (meta?.demo || meta?.latencyMs != null) && (
          <span className="turn-tags">
            {meta?.demo && <span className="tg demo">DEMO</span>}
            {meta?.latencyMs != null && <span className="tg">{meta.latencyMs}ms</span>}
          </span>
        )}
      </div>
      <div className="turn-text">
        {isUser ? message.content : <MessageContent text={message.content} />}
      </div>
      {(meta?.skills ?? []).map((s) => (
        <div key={s} className="tool-note" style={{ color: "var(--crimson-bright)" }}>
          ✦ skill · {s}
        </div>
      ))}
      {meta?.knowledge && meta.knowledge.length > 0 && (
        <div className="tool-note" style={{ color: "var(--text-dim)" }}>
          ▤ grounded in · {meta.knowledge.join(", ")}
        </div>
      )}
      {tools.map((t, i) => (
        <div key={i} className="tool-note">
          ⋯ {t.tool} · {t.status}
        </div>
      ))}
    </div>
  );
}
