import { useMemo, useState } from "react";
import type { Conversation, SystemStatus } from "@sable/core";

interface Props {
  conversations: Conversation[];
  activeId: string | null;
  status: SystemStatus | null;
  onNew: () => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onSettings: () => void;
}

export function Sidebar({ conversations, activeId, status, onNew, onOpen, onDelete, onSettings }: Props) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => c.title.toLowerCase().includes(q));
  }, [conversations, query]);

  const stateClass =
    status?.core.state === "connected" ? "ok" : status?.core.state === "offline" ? "err" : "warn";

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark" />
        <div>
          <div className="brand-name">SABLE</div>
          <div className="brand-sub">AI PLATFORM · v0.1</div>
        </div>
      </div>

      <button className="btn-new" onClick={onNew}>
        <span className="plus">+</span> New Conversation
      </button>

      <div className="search">
        <span className="ico">⌕</span>
        <input
          placeholder="Search conversations"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="section-label">Conversations</div>
      <div className="conv-list">
        {filtered.length === 0 && <div className="act-empty" style={{ padding: "8px 6px" }}>No conversations</div>}
        {filtered.map((c) => (
          <div
            key={c.id}
            className={`conv${c.id === activeId ? " active" : ""}`}
            onClick={() => onOpen(c.id)}
          >
            <span className="conv-title">{c.title}</span>
            <button
              className="conv-del"
              title="Delete"
              onClick={(e) => {
                e.stopPropagation();
                onDelete(c.id);
              }}
            >
              ×
            </button>
          </div>
        ))}
      </div>

      <div className="sidebar-foot">
        <div className="foot-item" onClick={onSettings} role="button">
          <span>⚙</span> Settings
        </div>
        <div className="foot-item">
          <span>◈</span> System Status
          <span className={`dot ${stateClass} pulse`} />
        </div>
      </div>
    </aside>
  );
}
