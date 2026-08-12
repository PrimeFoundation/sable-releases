import { useEffect, useRef, useState } from "react";
import { SableMark, Icon } from "./icons";
import type { STTStatus } from "../voice/whisper";

interface Props {
  speaking?: boolean;
  voiceMode?: boolean;
  voiceAvailable?: boolean;
  voiceStatus?: STTStatus;
  onToggleVoice?: () => void;
  /** Genuinely unread, actionable notifications (0 hides the badge). */
  unreadNotifications?: number;
  notifications?: { id: number; time: number; label: string }[];
  onNotificationsSeen?: () => void;
  eyesActive?: boolean;
  eyesMode?: string;
  onToggleEyes?: () => void;
}

function ago(t: number): string {
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

/**
 * Custom frameless titlebar — deliberately quiet: brand on the left, global controls
 * (notifications, voice, window) on the right, nothing decorative centered.
 */
export function Titlebar({ speaking, voiceMode, voiceAvailable, voiceStatus, onToggleVoice, unreadNotifications = 0, notifications = [], onNotificationsSeen, eyesActive = false, eyesMode = "off", onToggleEyes }: Props) {
  const [bellOpen, setBellOpen] = useState(false);
  const bellRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!bellOpen) return;
    onNotificationsSeen?.(); // opening the panel marks them read
    const onDown = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) setBellOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [bellOpen, onNotificationsSeen]);
  const w = window.sableNative;

  const label = !voiceAvailable
    ? "No voice"
    : !voiceMode
      ? "Voice off"
      : speaking
        ? "Speaking…"
        : voiceStatus === "loading"
          ? "Loading voice…"
          : voiceStatus === "transcribing"
            ? "Transcribing…"
            : voiceStatus === "error"
              ? "Voice error"
              : "Listening";

  return (
    <div className="titlebar">
      <div className="tb-left">
        <span className={`presence-mini${speaking ? " speaking" : ""}`} style={{ color: "var(--crimson)", display: "flex" }}>
          <SableMark size={15} />
        </span>
        <span className="tb-word">SABLE</span>
      </div>
      <div className="tb-right">
        <div className="tb-bell-wrap" ref={bellRef}>
          <button
            className="tb-btn tb-bell"
            title="Notifications"
            onClick={() => setBellOpen((o) => !o)}
          >
            <Icon name="bell" size={14} />
            {unreadNotifications > 0 && <span className="tb-bell-badge">{unreadNotifications > 9 ? "9+" : unreadNotifications}</span>}
          </button>
          {bellOpen && (
            <div className="tb-notif-panel">
              <div className="tb-notif-head">Notifications</div>
              {notifications.length === 0 ? (
                <div className="tb-notif-empty">You’re all caught up.</div>
              ) : (
                <div className="tb-notif-list">
                  {notifications.slice(0, 12).map((n) => (
                    <div className="tb-notif-item" key={n.id}>
                      <span className="tb-notif-label">{n.label}</span>
                      <span className="tb-notif-time">{ago(n.time)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        <button
          className={`tb-eyes${eyesActive ? " on" : ""}`}
          onClick={() => onToggleEyes?.()}
          title={eyesActive ? `Camera on (${eyesMode}) — turn Sable's eyes off` : "Turn Sable's eyes on"}
        >
          <Icon name={eyesActive ? "eye" : "eyeoff"} size={13} />
          <span>{eyesActive ? `Eyes · ${eyesMode}` : "Eyes off"}</span>
        </button>
        <button
          className={`tb-voice${voiceMode ? " on" : ""}${voiceStatus === "error" ? " err" : ""}`}
          onClick={() => onToggleVoice?.()}
          disabled={!voiceAvailable}
          title={voiceMode ? "Turn voice off" : "Turn voice on"}
        >
          <Icon name="mic" size={13} />
          <span>{label}</span>
        </button>
        <button className="tb-btn" title="Minimize" onClick={() => w?.minimize?.()}>
          <svg width="11" height="11" viewBox="0 0 11 11">
            <path d="M2 5.5h7" stroke="currentColor" strokeWidth="1" />
          </svg>
        </button>
        <button className="tb-btn" title="Maximize" onClick={() => w?.toggleMaximize?.()}>
          <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
            <rect x="2.2" y="2.2" width="6.6" height="6.6" stroke="currentColor" strokeWidth="1" />
          </svg>
        </button>
        <button className="tb-btn close" title="Close" onClick={() => w?.closeWindow?.()}>
          <svg width="11" height="11" viewBox="0 0 11 11">
            <path d="M2.5 2.5l6 6M8.5 2.5l-6 6" stroke="currentColor" strokeWidth="1" />
          </svg>
        </button>
      </div>
    </div>
  );
}
