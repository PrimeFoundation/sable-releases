import { useState } from "react";
import type { SystemStatus } from "@sable/core";
import { Composer } from "../components/Composer";
import { Icon, SableMark, type IconName } from "../components/icons";
import { SablePresence } from "../components/SablePresence";
import { ActivityHud } from "../components/ActivityHud";
import { useVisualState } from "../state/useVisualState";

const QUICK: { label: string; sub: string; icon: IconName; frame: string }[] = [
  { label: "Analyze", sub: "Inspect data and files", icon: "analyze", frame: "Analyze this: " },
  { label: "Research", sub: "Find information and insights", icon: "research", frame: "Research " },
  { label: "Plan", sub: "Create a strategy or roadmap", icon: "plan", frame: "Help me plan " },
  { label: "Create", sub: "Generate content or code", icon: "create", frame: "Create " },
  { label: "Execute", sub: "Run tasks and automate", icon: "execute", frame: "Execute: " },
];

interface Props {
  ownerName: string;
  status: SystemStatus | null;
  onSubmit: (text: string) => void;
  speaking?: boolean;
  voiceMode?: boolean;
  voiceError?: string;
}

export function HomeView({ ownerName, status, onSubmit, speaking, voiceMode, voiceError }: Props) {
  const [draft, setDraft] = useState("");
  const hour = new Date().getHours();
  const part = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";

  // The insignia now reflects Sable's real state (voice + live events), not just voice.
  const { visualState, activities } = useVisualState({ speaking: !!speaking, listening: !!voiceMode });

  const state = status?.core.state ?? "demo";
  const stateDot = state === "connected" ? "ok" : state === "offline" ? "err" : "warn";

  return (
    <div className="home">
      <div className="home-mark">
        <SableMark size={620} />
      </div>
      <div className="home-inner">
        <div style={{ marginBottom: 28 }}>
          <SablePresence state={visualState} size={128} />
          <ActivityHud activities={activities} />
        </div>
        <div className="home-greeting">
          Good {part}, <b>{ownerName}</b>.
        </div>
        <div className="home-sub">What shall we accomplish today?</div>
        {voiceError && (
          <div className="init-error" style={{ marginTop: 10, fontSize: 12 }}>
            Voice: {voiceError}
          </div>
        )}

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
          <div className="eyebrow" style={{ marginTop: 26, marginBottom: 12 }}>Quick Actions</div>
          <div className="quick-grid">
            {QUICK.map((q) => (
              <button key={q.label} className="quick-card" onClick={() => setDraft(q.frame)}>
                <Icon name={q.icon} size={18} />
                <span className="qc-label">{q.label}</span>
                <span className="qc-sub">{q.sub}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
