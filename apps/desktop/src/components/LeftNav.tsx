import { useEffect, useRef, useState } from "react";
import type { Conversation, SystemStatus } from "@sable/core";
import { Icon, SableMark, type IconName } from "./icons";

export type View =
  | "home"
  | "chats"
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

// The primary nav — kept lean. Conversations live under "Chats" (the list + New Chat);
// Agents/Tools/Skills/System moved into the profile menu under the owner's name.
const ITEMS: { view: View; label: string; icon: IconName; ownerOnly?: boolean }[] = [
  { view: "home", label: "Home", icon: "home" },
  { view: "sessions", label: "Chats", icon: "sessions" },
  { view: "tasks", label: "Tasks", icon: "tasks" },
  { view: "research", label: "Research", icon: "research", ownerOnly: true },
];

// The workspace tools that used to clutter the nav — now under the profile menu.
const MENU_ITEMS: { view: View; label: string; icon: IconName; ownerOnly?: boolean }[] = [
  { view: "agents", label: "Agents", icon: "agents" },
  { view: "tools", label: "Tools", icon: "tools" },
  { view: "skills", label: "Skills", icon: "skills" },
  { view: "terminal", label: "Terminal", icon: "terminal", ownerOnly: true },
  { view: "system", label: "System & Settings", icon: "tools" },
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
  eyesActive: boolean;
  eyesMode: string;
  onEyesOff: () => void;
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
  eyesActive,
  eyesMode,
  onEyesOff,
}: Props) {
  const state = status?.core.state ?? "demo";
  const stateDot = state === "connected" ? "ok" : state === "offline" ? "err" : "warn";
  const stateLabel = state === "connected" ? "ONLINE" : state === "offline" ? "OFFLINE" : "DEMO";

  const [menuOpen, setMenuOpen] = useState(false);
  const footRef = useRef<HTMLDivElement>(null);
  // Close the profile menu on an outside click.
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (footRef.current && !footRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [menuOpen]);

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
        <Icon name="plus" size={16} /> New Chat
      </button>

      <div className="nav-section">
        {ITEMS.filter((it) => !it.ownerOnly || isOwner).map((it) => {
          const c = countFor(it.view);
          // "Chats" stays highlighted while a conversation is open.
          const active = view === it.view || (it.view === "sessions" && (view === "session" || view === "chats"));
          return (
            <button key={it.view} className={`nav-item${active ? " active" : ""}`} onClick={() => onNavigate(it.view)}>
              <Icon name={it.icon} />
              {it.label}
              {c !== undefined && c > 0 && <span className="nav-count">{c}</span>}
            </button>
          );
        })}
      </div>

      <div className="nav-divider" />

      <div className="nav-recent">
        <div className="eyebrow lab">Recent Chats</div>
        {conversations.length === 0 && <div className="act-empty" style={{ padding: "4px 12px" }}>None yet</div>}
        {conversations.slice(0, 12).map((c) => (
          <div key={c.id} className={`recent-row${c.id === activeId && view === "session" ? " active" : ""}`}>
            <button className="recent-item" onClick={() => onOpenSession(c.id)} title={c.title}>
              {c.title}
            </button>
            <button
              className="recent-del"
              title="Delete chat"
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

      {/* Persistent Eyes control — obvious and always visible. Red when the camera
          is live; one click turns it off. When off, opens Eyes settings. */}
      <button
        onClick={eyesActive ? onEyesOff : () => onNavigate("system")}
        title={eyesActive ? `Camera on (${eyesMode}) — click to turn Sable's eyes off` : "Sable's eyes are off — click for Eyes settings"}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          margin: "0 8px 6px",
          padding: "7px 10px",
          borderRadius: "var(--r)",
          border: `1px solid ${eyesActive ? "var(--crimson)" : "var(--line)"}`,
          background: eyesActive ? "rgba(220,38,38,0.12)" : "transparent",
          color: eyesActive ? "var(--crimson-bright)" : "var(--text-dim)",
          font: "inherit",
          fontSize: 12,
          cursor: "pointer",
          width: "calc(100% - 16px)",
        }}
      >
        <span className={`dot ${eyesActive ? "err live" : "idle"}`} />
        {eyesActive ? `Eyes on · ${eyesMode}` : "Eyes off"}
      </button>

      <div className="nav-foot" ref={footRef} style={{ position: "relative" }}>
        {menuOpen && (
          <div
            style={{
              position: "absolute",
              bottom: "calc(100% + 6px)",
              left: 8,
              right: 8,
              background: "var(--panel-2)",
              border: "1px solid var(--line-2)",
              borderRadius: "var(--r)",
              padding: 4,
              boxShadow: "0 8px 28px rgba(0,0,0,0.5)",
              zIndex: 20,
            }}
          >
            {MENU_ITEMS.filter((it) => !it.ownerOnly || isOwner).map((it) => {
              const c = it.view === "agents" ? counts.agents : it.view === "tools" ? counts.tools : it.view === "skills" ? counts.skills : undefined;
              return (
                <button
                  key={it.view}
                  className="nav-item"
                  style={{ width: "100%" }}
                  onClick={() => {
                    setMenuOpen(false);
                    onNavigate(it.view);
                  }}
                >
                  <Icon name={it.icon} />
                  {it.label}
                  {c !== undefined && c > 0 && <span className="nav-count">{c}</span>}
                </button>
              );
            })}
            <div style={{ height: 1, background: "var(--line)", margin: "4px 6px" }} />
            <button className="nav-item" style={{ width: "100%" }} onClick={() => { setMenuOpen(false); onOpenProfiles(); }}>
              <Icon name="agents" />
              Switch profile
            </button>
          </div>
        )}
        <button className={`who${menuOpen ? " active" : ""}`} onClick={() => setMenuOpen((o) => !o)} title="Menu — Agents, Tools, Skills, System" style={{ display: "flex", alignItems: "center", gap: 10, flex: 1 }}>
          <span className="avatar-sq">{activeName.slice(0, 2).toUpperCase()}</span>
          <span style={{ textAlign: "left" }}>
            <div className="n">{activeName}</div>
            <div className="s">{activeRole}</div>
          </span>
        </button>
        <span className={`dot ${stateDot} live`} title={`Sable ${stateLabel}`} style={{ marginLeft: "auto" }} />
      </div>
    </nav>
  );
}
