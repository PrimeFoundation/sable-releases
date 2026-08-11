import type { Conversation, SystemStatus } from "@sable/core";
import { Icon, SableMark, type IconName } from "./icons";

export type View =
  | "home"
  | "session"
  | "sessions"
  | "memory"
  | "tasks"
  | "agents"
  | "tools"
  | "skills"
  | "system"
  | "research"
  | "terminal";

const ITEMS: { view: View; label: string; icon: IconName; ownerOnly?: boolean }[] = [
  { view: "home", label: "Home", icon: "home" },
  { view: "sessions", label: "Sessions", icon: "sessions" },
  { view: "tasks", label: "Tasks", icon: "tasks" },
  { view: "agents", label: "Agents", icon: "agents" },
  { view: "tools", label: "Tools", icon: "tools" },
  { view: "skills", label: "Skills", icon: "skills" },
  { view: "system", label: "System", icon: "system" },
  // Aeon — the research intelligence. Owner-only.
  { view: "research", label: "Research", icon: "research", ownerOnly: true },
  // Developer console — only the owner sees it.
  { view: "terminal", label: "Terminal", icon: "terminal", ownerOnly: true },
];

interface Props {
  view: View;
  activeName: string;
  activeRole: string;
  onOpenProfiles: () => void;
  status: SystemStatus | null;
  conversations: Conversation[];
  activeId: string | null;
  counts: { tools: number; agents: number; skills: number };
  isOwner: boolean;
  onNavigate: (v: View) => void;
  onNewSession: () => void;
  onOpenSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
}

export function LeftNav({
  view,
  activeName,
  activeRole,
  onOpenProfiles,
  status,
  conversations,
  activeId,
  counts,
  isOwner,
  onNavigate,
  onNewSession,
  onOpenSession,
  onDeleteSession,
}: Props) {
  const state = status?.core.state ?? "demo";
  const stateDot = state === "connected" ? "ok" : state === "offline" ? "err" : "warn";
  const stateLabel = state === "connected" ? "ONLINE" : state === "offline" ? "OFFLINE" : "DEMO";

  const countFor = (v: View): number | undefined => {
    if (v === "tools") return counts.tools;
    if (v === "skills") return counts.skills;
    if (v === "agents") return counts.agents;
    if (v === "sessions") return conversations.length;
    return undefined;
  };

  return (
    <nav className="nav">
      <div className="nav-brand">
        <span style={{ color: "var(--text)" }}>
          <SableMark size={26} />
        </span>
        <span className="word">SABLE</span>
      </div>

      <button className="nav-new" onClick={onNewSession}>
        <Icon name="plus" size={16} /> New Session
      </button>

      <div className="nav-section">
        {ITEMS.filter((it) => !it.ownerOnly || isOwner).map((it) => {
          const c = countFor(it.view);
          const active = view === it.view || (it.view === "sessions" && view === "session");
          return (
            <button
              key={it.view}
              className={`nav-item${active ? " active" : ""}`}
              onClick={() => onNavigate(it.view)}
            >
              <Icon name={it.icon} />
              {it.label}
              {c !== undefined && c > 0 && <span className="nav-count">{c}</span>}
            </button>
          );
        })}
      </div>

      <div className="nav-divider" />

      <div className="nav-recent">
        <div className="eyebrow lab">Recent Sessions</div>
        {conversations.length === 0 && <div className="act-empty" style={{ padding: "4px 12px" }}>None yet</div>}
        {conversations.slice(0, 12).map((c) => (
          <div key={c.id} className={`recent-row${c.id === activeId && view === "session" ? " active" : ""}`}>
            <button className="recent-item" onClick={() => onOpenSession(c.id)} title={c.title}>
              {c.title}
            </button>
            <button
              className="recent-del"
              title="Delete session"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteSession(c.id);
              }}
            >
              ✕
            </button>
          </div>
        ))}
      </div>

      <button className="nav-foot" onClick={onOpenProfiles} title="Switch profile">
        <div className="avatar-sq">{activeName.slice(0, 2).toUpperCase()}</div>
        <div className="who">
          <div className="n">{activeName}</div>
          <div className="s">{activeRole}</div>
        </div>
        <span className={`dot ${stateDot} live`} title={`Sable ${stateLabel}`} style={{ marginLeft: "auto" }} />
      </button>
    </nav>
  );
}
