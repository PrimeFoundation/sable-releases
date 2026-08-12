import { useEffect, useState } from "react";
import type { Conversation, ConversationHit } from "@sable/core";

interface Props {
  conversations: Conversation[];
  onOpen: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onSearch: (query: string) => Promise<ConversationHit[]>;
}

function ago(t: number): string {
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export function SessionsView({ conversations, onOpen, onNew, onDelete, onSearch }: Props) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<ConversationHit[] | null>(null);

  // Debounced content search across conversations.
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
        <span className="crumb">Chats</span>
        <span className="title">Your Chats</span>
        <button className="btn" style={{ marginLeft: "auto", padding: "7px 13px" }} onClick={onNew}>
          + New Chat
        </button>
      </header>
      <div className="work-body">
        <div className="page">
          <input
            className="session-search"
            placeholder="Search all conversations…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />

          {hits !== null ? (
            hits.length === 0 ? (
              <div className="empty-state">No matches for “{query.trim()}”.</div>
            ) : (
              <div className="grid">
                {hits.map((h) => (
                  <div className="card" key={h.conversationId} style={{ cursor: "pointer" }} onClick={() => onOpen(h.conversationId)}>
                    <div className="card-head">
                      <span className="nm">{h.title}</span>
                    </div>
                    <p style={{ fontSize: 12, color: "var(--text-dim)", lineHeight: 1.5 }}>{h.snippet}</p>
                    <p className="mono" style={{ fontSize: 11 }}>{ago(h.matchedAt)}</p>
                  </div>
                ))}
              </div>
            )
          ) : (
            <>
              {conversations.length === 0 && <div className="empty-state">No chats yet — start one with “New Chat”.</div>}
              <div className="grid">
                {conversations.map((c) => (
                  <div className="card" key={c.id} style={{ cursor: "pointer" }} onClick={() => onOpen(c.id)}>
                    <div className="card-head">
                      <span className="nm">{c.title}</span>
                      <button
                        className="st"
                        title="Delete"
                        style={{ background: "none" }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onDelete(c.id);
                        }}
                      >
                        ✕
                      </button>
                    </div>
                    <p className="mono" style={{ fontSize: 11 }}>
                      {c.messageCount} messages · {ago(c.updatedAt)}
                    </p>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
