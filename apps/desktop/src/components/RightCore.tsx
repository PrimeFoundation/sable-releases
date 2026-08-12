import type { SystemStatus } from "@sable/core";
import type { ActivityItem } from "../state/useSable";

interface Props {
  status: SystemStatus | null;
  activity: ActivityItem[];
  tasksActive: number;
}

function uptime(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  // Drop seconds once we're past a minute — keeps the row short and stops it
  // reflowing every second.
  return h > 0 ? `${h}h ${m}m` : m > 0 ? `${m}m` : `${s}s`;
}
function clock(t: number): string {
  return new Date(t).toLocaleTimeString([], { hour12: false });
}

export function RightCore({ status, activity, tasksActive }: Props) {
  const state = status?.core.state ?? "demo";
  const coreDot = state === "connected" ? "ok" : state === "offline" ? "err" : "warn";
  const modelStatus = status?.model.status ?? "unconfigured";
  const modelDot = modelStatus === "ready" ? "ok" : modelStatus === "error" ? "err" : "idle";

  const rows: { k: string; v: React.ReactNode; sub?: string }[] = [
    {
      k: "Core",
      v: (
        <>
          <span className={`dot ${coreDot} live`} /> {state === "connected" ? "Connected" : state === "offline" ? "Offline" : "Demo"}
        </>
      ),
    },
    {
      k: "Model",
      v: (
        <>
          <span className={`dot ${modelDot}`} /> {status?.model.demo ? "DEMO / MOCK" : status?.model.label ?? "—"}
        </>
      ),
      sub: status?.model.model,
    },
    {
      k: "Memory",
      v: (
        <>
          <span className="dot ok" /> Ready
        </>
      ),
      sub: `${status?.memory.facts ?? 0} learned`,
    },
    {
      k: "Tools",
      v: (
        <>
          <span className={`dot ${status?.tools.active ? "warn" : "idle"}`} /> {status?.tools.registered ?? 0}
        </>
      ),
    },
    {
      k: "Agents",
      v: (
        <>
          <span className={`dot ${status?.agents.active ? "warn" : "idle"}`} /> {status?.agents.registered ?? 0}
        </>
      ),
    },
    {
      k: "Tasks",
      v: (
        <>
          <span className={`dot ${tasksActive ? "warn" : "idle"}`} /> {tasksActive} active
        </>
      ),
    },
    {
      k: "System",
      v: (
        <>
          <span className="dot ok" /> Healthy
        </>
      ),
      sub: `v${status?.system.version ?? "0.1.0"} · ${uptime(status?.system.uptimeMs ?? 0)}`,
    },
  ];

  return (
    <aside className="core">
      <div className="core-head">
        <span className="t">Sable Core</span>
        <span className={`dot ${coreDot} live`} />
      </div>

      <div className="core-rows">
        {rows.map((r) => (
          <div className="core-row" key={r.k}>
            <span className="k">{r.k}</span>
            <span className="v">
              {r.v}
              {r.sub && <span className="sub">· {r.sub}</span>}
            </span>
          </div>
        ))}
      </div>

      {/* Raw activity is secondary — behind a disclosure, collapsed by default. */}
      <details className="core-activity">
        <summary>Activity details{activity.length > 0 ? ` · ${activity.length}` : ""}</summary>
        {activity.length === 0 ? (
          <div className="act-empty">No recent activity.</div>
        ) : (
          <div className="act">
            {activity.slice(0, 40).map((a) => (
              <div key={a.id} className={`act-line ${a.type}`}>
                <span className="mk" />
                <span className="tm">{clock(a.time)}</span>
                <span className="tx">{a.label}</span>
              </div>
            ))}
          </div>
        )}
      </details>
    </aside>
  );
}
