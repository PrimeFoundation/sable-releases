import type { Conversation } from "@sable/core";

interface Props {
  conversations: Conversation[];
  onOpen: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
}

function ago(t: number): string {
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export function SessionsView({ conversations, onOpen, onNew, onDelete }: Props) {
  return (
    <>
      <header className="work-head">
        <span className="crumb">Sessions</span>
        <span className="title">All Sessions</span>
        <button className="btn" style={{ marginLeft: "auto", padding: "7px 13px" }} onClick={onNew}>
          + New Session
        </button>
      </header>
      <div className="work-body">
        <div className="page">
          {conversations.length === 0 && <div className="empty-state">No sessions yet.</div>}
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
        </div>
      </div>
    </>
  );
}
