import type { Task } from "@sable/core";

function ago(t: number): string {
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
}
function ms(t: Task): string {
  return `${((t.updatedAt - t.createdAt) / 1000).toFixed(1)}s`;
}

/**
 * The task workspace. Every unit of Sable's work — model calls, tool use,
 * approvals — is tracked here with a live step timeline. Longer multi-step
 * agent jobs will surface the same way as they arrive.
 */
export function TasksView({ tasks }: { tasks: Task[] }) {
  const active = tasks.filter((t) => t.status === "running");
  const past = tasks.filter((t) => t.status !== "running");

  return (
    <>
      <header className="work-head">
        <span className="title">Tasks</span>
        <span className="subtitle">Everything Sable does runs as a tracked task.</span>
        {active.length > 0 && (
          <span className="pill" style={{ marginLeft: "auto" }}>
            <span className="dot warn live" /> {active.length} active
          </span>
        )}
      </header>
      <div className="work-body">
        <div className="page page-narrow">
          {tasks.length === 0 && (
            <div className="empty-state-block">
              <div className="empty-state-title">No tasks yet</div>
              <p className="empty-state-text">Tasks appear here as Sable works — model calls, tool use, and approvals, each with a live timeline.</p>
            </div>
          )}

          {active.length > 0 && <div className="group-label">Active</div>}
          {active.map((t) => (
            <TaskCard key={t.id} task={t} active />
          ))}

          {past.length > 0 && <div className="group-label">Recent</div>}
          {past.slice(0, 20).map((t) => (
            <TaskCard key={t.id} task={t} />
          ))}
        </div>
      </div>
    </>
  );
}

function TaskCard({ task, active }: { task: Task; active?: boolean }) {
  const dot = task.status === "running" ? "warn" : task.status === "failed" ? "err" : "ok";
  return (
    <div className={active ? "task-card" : "card"} style={{ marginBottom: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span className={`dot ${dot}${active ? " live" : ""}`} />
        <span style={{ fontSize: active ? 15 : 14, fontWeight: 500, flex: 1 }}>{task.label}</span>
        <span className="pill">{task.status === "running" ? "Running" : task.status === "failed" ? "Failed" : "Done"}</span>
      </div>

      <div className="task-grid" style={{ marginTop: active ? 18 : 12 }}>
        <div>
          <div className="k">Current action</div>
          <div className="v">{task.currentAction}</div>
        </div>
        <div>
          <div className="k">Tools</div>
          <div className="v">{task.tools.length ? task.tools.join(" · ") : "—"}</div>
        </div>
        <div>
          <div className="k">Steps</div>
          <div className="v mono">{task.steps.length}</div>
        </div>
        <div>
          <div className="k">{task.status === "running" ? "Started" : "Duration"}</div>
          <div className="v mono">{task.status === "running" ? ago(task.createdAt) : ms(task)}</div>
        </div>
      </div>

      {active && task.steps.length > 0 && (
        <div style={{ marginTop: 16, borderTop: "1px solid var(--line)", paddingTop: 12 }}>
          {task.steps.slice(-6).map((s, i) => (
            <div key={i} className="act-line" style={{ marginBottom: 6 }}>
              <span className="mk" />
              <span className="tm">{new Date(s.at).toLocaleTimeString([], { hour12: false })}</span>
              <span className="tx">{s.detail}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
