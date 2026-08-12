import { useEffect, useRef, useState } from "react";
import type { Conversation, ConversationHit } from "@sable/core";

interface Props {
  conversations: Conversation[];
  onOpen: (id: string) => void;
  onStart: (text: string) => void;
  onDelete: (id: string) => void;
  onSearch: (query: string) => Promise<ConversationHit[]>;
}

function ago(t: number): string {
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 604800) return `${Math.floor(s / 86400)}d ago`;
  return new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** The welcome/compact composer — starting a chat only happens on send. */
function ChatComposer({ onStart, compact }: { onStart: (text: string) => void; compact: boolean }) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 200) + "px";
  }, [text]);
  const submit = () => {
    const t = text.trim();
    if (!t) return;
    setText("");
    onStart(t);
  };
  return (
    <div className={`chat-composer${compact ? " compact" : ""}`}>
      <textarea
        ref={ref}
        rows={1}
        value={text}
        placeholder="Message Sable…"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
        }}
      />
      <button className="composer-send" onClick={submit} disabled={!text.trim()} title="Send">
        ↑
      </button>
    </div>
  );
}

function ChatRow({ c, onOpen, onDelete }: { c: Conversation; onOpen: () => void; onDelete: () => void }) {
  return (
    <div className="chat-row" onClick={onOpen}>
      <div className="chat-row-main">
        <span className="chat-row-title">{c.title || "Untitled chat"}</span>
        <span className="chat-row-meta">{c.messageCount} message{c.messageCount === 1 ? "" : "s"} · {ago(c.updatedAt)}</span>
      </div>
      <button
        className="chat-row-menu"
        title="Delete chat"
        onClick={(e) => {
          e.stopPropagation();
          onDelete();
        }}
      >
        ✕
      </button>
    </div>
  );
}

export function SessionsView({ conversations, onOpen, onStart, onDelete, onSearch }: Props) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<ConversationHit[] | null>(null);
  const empty = conversations.length === 0;

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setHits(null);
      return;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      void onSearch(q).then((h) => !cancelled && setHits(h));
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query, onSearch]);

  return (
    <>
      <header className="work-head">
        <span className="title">Chats</span>
      </header>
      <div className="work-body">
        <div className="page page-narrow">
          {empty ? (
            // Intentional centered empty composition.
            <div className="chats-welcome">
              <h2 className="chats-welcome-prompt">What would you like to work on?</h2>
              <ChatComposer onStart={onStart} compact={false} />
              <p className="chats-welcome-hint">A chat is saved once you send your first message.</p>
            </div>
          ) : (
            <>
              <ChatComposer onStart={onStart} compact />
              <input
                className="session-search"
                placeholder="Search conversations…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {hits !== null ? (
                hits.length === 0 ? (
                  <div className="empty-state">No matches for “{query.trim()}”.</div>
                ) : (
                  <div className="chat-list">
                    {hits.map((h) => (
                      <div className="chat-row" key={h.conversationId} onClick={() => onOpen(h.conversationId)}>
                        <div className="chat-row-main">
                          <span className="chat-row-title">{h.title}</span>
                          <span className="chat-row-preview">{h.snippet}</span>
                          <span className="chat-row-meta">{ago(h.matchedAt)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              ) : (
                <div className="chat-list">
                  {conversations.map((c) => (
                    <ChatRow key={c.id} c={c} onOpen={() => onOpen(c.id)} onDelete={() => onDelete(c.id)} />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}
