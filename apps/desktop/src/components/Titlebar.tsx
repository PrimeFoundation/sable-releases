import { useEffect, useState } from "react";
import { SableMark } from "./icons";

function clock(): string {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/** Custom frameless titlebar: brand, live clock, and window controls. */
export function Titlebar({ speaking }: { speaking?: boolean }) {
  const [time, setTime] = useState(clock());
  useEffect(() => {
    const t = setInterval(() => setTime(clock()), 10_000);
    return () => clearInterval(t);
  }, []);
  const w = window.sableNative;

  return (
    <div className="titlebar">
      <div className="tb-left">
        <span className={`presence-mini${speaking ? " speaking" : ""}`} style={{ color: "var(--crimson)", display: "flex" }}>
          <SableMark size={15} />
        </span>
        <span className="tb-word">SABLE</span>
      </div>
      <div className="tb-center mono">{time}</div>
      <div className="tb-right">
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
