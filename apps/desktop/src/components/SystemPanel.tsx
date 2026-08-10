import type { SystemStatus } from "@sable/core";
import type { ActivityItem, NativeInfo } from "../state/useSable";

interface Props {
  status: SystemStatus | null;
  activity: ActivityItem[];
  native: NativeInfo | undefined;
}

function fmtUptime(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${h}h ${m}m ${sec}s`;
}

function fmtTime(t: number): string {
  const d = new Date(t);
  return d.toLocaleTimeString([], { hour12: false });
}

export function SystemPanel({ status, activity, native }: Props) {
  const modelStatus = status?.model.status ?? "unconfigured";
  const modelDot = modelStatus === "ready" ? "ok" : modelStatus === "error" ? "err" : "idle";
  const coreState = status?.core.state ?? "demo";

  return (
    <aside className="system">
      <div className="sys-head">
        <h3>SYSTEM</h3>
      </div>

      <div className="sys-block">
        <div className="sys-row">
          <span className="sys-key">Sable Core</span>
          <span className="sys-val">
            <span className="dot ok pulse" /> ONLINE
          </span>
        </div>
        <div className="sys-sub">state · {coreState.toUpperCase()}</div>
      </div>

      <div className="sys-block">
        <div className="sys-row">
          <span className="sys-key">Model</span>
          <span className="sys-val">
            <span className={`dot ${modelDot}`} />
            {status?.model.demo ? "DEMO / MOCK" : status?.model.label ?? "—"}
          </span>
        </div>
        <div className="sys-sub">
          {status?.model.model ?? "—"} · {modelStatus}
        </div>
      </div>

      <div className="sys-block">
        <div className="sys-row">
          <span className="sys-key">Memory</span>
          <span className="sys-val">
            <span className="dot ok" /> READY
          </span>
        </div>
        <div className="sys-sub">
          {status?.memory.conversations ?? 0} conversations · {status?.memory.messages ?? 0} messages
        </div>
        <div className="sys-sub" style={{ color: (status?.memory.facts ?? 0) > 0 ? "var(--accent)" : undefined }}>
          {status?.memory.facts ?? 0} memories learned
        </div>
      </div>

      <div className="sys-block">
        <div className="sys-row">
          <span className="sys-key">Tools</span>
          <span className="sys-val">
            <span className={`dot ${status?.tools.active ? "warn" : "idle"}`} />
            {status?.tools.active ?? 0} ACTIVE
          </span>
        </div>
        <div className="sys-sub">{status?.tools.registered ?? 0} registered</div>
      </div>

      <div className="sys-block">
        <div className="sys-row">
          <span className="sys-key">Agents</span>
          <span className="sys-val">
            <span className={`dot ${status?.agents.active ? "warn" : "idle"}`} />
            {status?.agents.active ?? 0} ACTIVE
          </span>
        </div>
        <div className="sys-sub">{status?.agents.registered ?? 0} registered</div>
      </div>

      <div className="sys-block">
        <div className="sys-row">
          <span className="sys-key">System</span>
          <span className="sys-val">
            <span className="dot ok" /> READY
          </span>
        </div>
        <div className="sys-sub">
          v{status?.system.version ?? "0.1.0"} · up {fmtUptime(status?.system.uptimeMs ?? 0)}
        </div>
        {native && <div className="sys-sub">electron {native.electron} · node {native.node}</div>}
      </div>

      <div className="activity">
        <h4>Activity Stream</h4>
        {activity.length === 0 ? (
          <div className="act-empty">Awaiting events…</div>
        ) : (
          <div className="act-list">
            {activity.map((a) => (
              <div key={a.id} className={`act-item ${a.type}`}>
                <span className="t">{fmtTime(a.time)}</span>
                <span className="l">{a.label}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
