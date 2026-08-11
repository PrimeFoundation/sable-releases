import { useEffect, useMemo, useRef, useState } from "react";
import type { TerminalLine, TerminalLevel } from "../state/useSable";

const LEVEL_COLOR: Record<TerminalLevel, string> = {
  info: "var(--text-dim)",
  success: "#3fb950",
  warn: "#d29922",
  error: "var(--crimson-bright)",
};

function hhmmss(t: number): string {
  return new Date(t).toLocaleTimeString(undefined, { hour12: false });
}

/**
 * The developer console — a live, chronological feed of Sable's internal events:
 * every tool/command, model call, self-check, self-modification, and error, with
 * codes and payloads. Owner-only (gated in the nav): this is the builder's view
 * into the machine, not something a guest profile should see.
 */
export function TerminalView({ lines, onClear }: { lines: TerminalLine[]; onClear: () => void }) {
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [follow, setFollow] = useState(true);
  const [q, setQ] = useState("");
  const bodyRef = useRef<HTMLDivElement>(null);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return lines.filter((l) => {
      if (errorsOnly && l.level !== "error" && l.level !== "warn") return false;
      if (needle && !(`${l.type} ${l.detail}`.toLowerCase().includes(needle))) return false;
      return true;
    });
  }, [lines, errorsOnly, q]);

  // Auto-scroll to the newest line while "follow" is on.
  useEffect(() => {
    if (follow && bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
  }, [shown, follow]);

  const errorCount = useMemo(() => lines.filter((l) => l.level === "error").length, [lines]);

  return (
    <>
      <header className="work-head">
        <span className="crumb">Terminal</span>
        <span className="title">Developer Console</span>
        <span className="pill" title="Only you, the owner, can see this">
          {lines.length} events{errorCount > 0 ? ` · ${errorCount} err` : ""}
        </span>
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginLeft: "auto" }}>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter… (e.g. VOICE)"
            style={{
              width: 170,
              padding: "7px 10px",
              borderRadius: "var(--r)",
              background: "var(--panel-2)",
              border: "1px solid var(--line-2)",
              color: "var(--text)",
              outline: "none",
              fontSize: 12.5,
            }}
          />
          <button className="btn" onClick={() => setQ("VOICE")}>Voice</button>
          <button className={`btn ${errorsOnly ? "primary" : ""}`} onClick={() => setErrorsOnly((v) => !v)}>
            {errorsOnly ? "Errors only" : "All events"}
          </button>
          <button className={`btn ${follow ? "primary" : ""}`} onClick={() => setFollow((v) => !v)}>
            {follow ? "Following" : "Paused"}
          </button>
          <button className="btn" onClick={onClear}>Clear</button>
        </div>
      </header>

      <div
        ref={bodyRef}
        className="terminal-body"
        onScroll={(e) => {
          const el = e.currentTarget;
          const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
          setFollow(atBottom);
        }}
      >
        {shown.length === 0 ? (
          <div className="terminal-empty">No events yet. Sable's internal activity will stream here.</div>
        ) : (
          shown.map((l) => (
            <div key={l.id} className="terminal-line">
              <span className="terminal-time">{hhmmss(l.time)}</span>
              <span className="terminal-type" style={{ color: LEVEL_COLOR[l.level] }}>{l.type}</span>
              {l.detail && <span className="terminal-detail">{l.detail}</span>}
            </div>
          ))
        )}
      </div>
    </>
  );
}
