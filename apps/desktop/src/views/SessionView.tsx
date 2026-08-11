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

  const state = status?.core.state ?? "demo";
  const connDot = state === "connected" ? "ok" : state === "offline" ? "err" : "warn";
  const connLabel = state === "connected" ? "Connected" : state === "offline" ? "Offline" : "Demo";

  return (
    <>
      <header className="work-head">
        <span className="crumb">Session</span>
        <span className="title">{conversation?.title ?? "Session"}</span>
        <span className="pill" style={{ marginLeft: "auto" }}>
          <span className={`dot ${connDot} live`} /> {connLabel}
        </span>
        {conversation && (
          <button
            className="head-action"
            title="Delete this session"
            onClick={() => onDelete(conversation.id)}
          >
            Delete
          </button>
        )}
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
