import { useState } from "react";
import type { SystemStatus } from "@sable/core";
import { Composer } from "../components/Composer";
import { Icon, SableMark, type IconName } from "../components/icons";

const QUICK: { label: string; icon: IconName; frame: string }[] = [
  { label: "Analyze", icon: "analyze", frame: "Analyze this: " },
  { label: "Research", icon: "research", frame: "Research " },
  { label: "Plan", icon: "plan", frame: "Help me plan " },
  { label: "Create", icon: "create", frame: "Create " },
  { label: "Execute", icon: "execute", frame: "Execute: " },
];

interface Props {
  ownerName: string;
  status: SystemStatus | null;
  onSubmit: (text: string) => void;
}

export function HomeView({ ownerName, status, onSubmit }: Props) {
  const [draft, setDraft] = useState("");
  const hour = new Date().getHours();
  const part = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";

  const state = status?.core.state ?? "demo";
  const stateDot = state === "connected" ? "ok" : state === "offline" ? "err" : "warn";

  return (
    <div className="home">
      <div className="home-mark">
        <SableMark size={620} />
      </div>
      <div className="home-inner">
        <div className="home-greeting">
          Good {part}, <b>{ownerName}</b>.
        </div>
        <div className="home-sub">What shall we accomplish today?</div>

        <div className="home-status">
          <div className="s">
            <span className="k">Core</span>
            <span className="v">
              <span className={`dot ${stateDot}`} /> {state.toUpperCase()}
            </span>
          </div>
          <div className="s">
            <span className="k">Model</span>
            <span className="v">{status?.model.demo ? "Demo / Mock" : status?.model.label ?? "—"}</span>
          </div>
          <div className="s">
            <span className="k">Memory</span>
            <span className="v">{status?.memory.facts ?? 0} learned</span>
          </div>
          <div className="s">
            <span className="k">Uptime</span>
            <span className="v">{Math.floor((status?.system.uptimeMs ?? 0) / 60000)}m</span>
          </div>
        </div>

        <div className="home-command">
          <Composer
            value={draft}
            onValue={setDraft}
            onSubmit={(t) => {
              onSubmit(t);
              setDraft("");
            }}
            autoFocus
            placeholder="Give Sable a command, or ask anything…"
          />
          <div className="quick-row">
            {QUICK.map((q) => (
              <button key={q.label} className="quick" onClick={() => setDraft(q.frame)}>
                <Icon name={q.icon} /> {q.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
