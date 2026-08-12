import { useEffect, useRef, useState } from "react";
import type { SystemStatus } from "@sable/core";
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
  | "terminal"
  | "patchnotes";

// Primary navigation ONLY — no New Chat, no recent-chat list, no drafts. Chats is the
// single destination for starting and resuming conversations. Workspace tools live in
// the profile menu.
const ITEMS: { view: View; label: string; icon: IconName; ownerOnly?: boolean }[] = [
  { view: "home", label: "Home", icon: "home" },
  { view: "sessions", label: "Chats", icon: "sessions" },
  { view: "tasks", label: "Tasks", icon: "tasks" },
  { view: "research", label: "Research", icon: "research", ownerOnly: true },
  { view: "patchnotes", label: "Patch Notes", icon: "notes" },
];

// Account + application controls (not primary navigation).
const MENU_ITEMS: { view: View; label: string; icon: IconName; ownerOnly?: boolean }[] = [
  { view: "agents", label: "Agents", icon: "agents" },
  { view: "tools", label: "Tools", icon: "tools" },
  { view: "skills", label: "Skills", icon: "skills" },
  { view: "terminal", label: "Terminal", icon: "terminal", ownerOnly: true },
  { view: "system", label: "System & Settings", icon: "system" },
];

interface Props {
  view: View;
  activeName: string;
  activeRole: string;
  onOpenProfiles: () => void;
  status: SystemStatus | null;
  isOwner: boolean;
  /** Genuinely unread / action-required chats — NOT a total. 0 hides the badge. */
  unreadChats?: number;
  /** New unread patch-notes release available. */
  patchNotesUnread?: boolean;
  onNavigate: (v: View) => void;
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
  isOwner,
  unreadChats = 0,
  patchNotesUnread = false,
  onNavigate,
  eyesActive,
  eyesMode,
  onEyesOff,
}: Props) {
  const state = status?.core.state ?? "demo";
  const stateDot = state === "connected" ? "ok" : state === "offline" ? "err" : "warn";
  const stateLabel = state === "connected" ? "ONLINE" : state === "offline" ? "OFFLINE" : "DEMO";

  const [menuOpen, setMenuOpen] = useState(false);
  const footRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (footRef.current && !footRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [menuOpen]);

  const badgeFor = (v: View): { count?: number; dot?: boolean } => {
    if (v === "sessions") return { count: unreadChats > 0 ? unreadChats : undefined };
    if (v === "patchnotes") return { dot: patchNotesUnread };
    return {};
  };

  return (
    <nav className="nav">
      <div className="nav-brand">
        <span style={{ color: "var(--text)" }}>
          <SableMark size={24} />
        </span>
        <span className="word">SABLE</span>
      </div>

      <div className="nav-section">
        {ITEMS.filter((it) => !it.ownerOnly || isOwner).map((it) => {
          const badge = badgeFor(it.view);
          // "Chats" stays selected while a conversation is open.
          const active = view === it.view || (it.view === "sessions" && (view === "session" || view === "chats"));
          return (
            <button
              key={it.view}
              className={`nav-item${active ? " active" : ""}`}
              onClick={() => onNavigate(it.view)}
              title={it.label}
            >
              <Icon name={it.icon} />
              <span className="nav-label">{it.label}</span>
              {badge.count !== undefined && <span className="nav-count">{badge.count}</span>}
              {badge.dot && <span className="nav-newdot" title="New" />}
            </button>
          );
        })}
      </div>

      <div className="nav-spacer" />

      {/* Persistent Eyes control — obvious and always visible. Red when the camera is
          live; one click turns it off. When off, opens Eyes settings. */}
      <button
        className={`nav-eyes${eyesActive ? " live" : ""}`}
        onClick={eyesActive ? onEyesOff : () => onNavigate("system")}
        title={eyesActive ? `Camera on (${eyesMode}) — click to turn Sable's eyes off` : "Sable's eyes are off — click for Eyes settings"}
      >
        <span className={`dot ${eyesActive ? "err live" : "idle"}`} />
        {eyesActive ? `Eyes on · ${eyesMode}` : "Eyes off"}
      </button>

      <div className="nav-foot" ref={footRef}>
        {menuOpen && (
          <div className="nav-menu">
            <button className="nav-item" onClick={() => { setMenuOpen(false); onOpenProfiles(); }}>
              <Icon name="agents" />
              <span className="nav-label">Switch profile</span>
            </button>
            <div className="nav-menu-sep" />
            {MENU_ITEMS.filter((it) => !it.ownerOnly || isOwner).map((it) => (
              <button
                key={it.view}
                className="nav-item"
                onClick={() => { setMenuOpen(false); onNavigate(it.view); }}
              >
                <Icon name={it.icon} />
                <span className="nav-label">{it.label}</span>
              </button>
            ))}
          </div>
        )}
        <button
          className={`who${menuOpen ? " active" : ""}`}
          onClick={() => setMenuOpen((o) => !o)}
          title="Account & settings"
        >
          <span className="avatar-sq">{activeName.slice(0, 2).toUpperCase()}</span>
          <span className="who-id">
            <span className="n">{activeName}</span>
            <span className="s">{activeRole}</span>
          </span>
          <span className={`dot ${stateDot} live`} title={`Sable ${stateLabel}`} style={{ marginLeft: "auto" }} />
        </button>
      </div>
    </nav>
  );
}
