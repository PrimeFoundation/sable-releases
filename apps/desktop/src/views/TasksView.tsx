/**
 * The task workspace. Long-running, multi-step work will live here once agents
 * and tools can execute. Today Sable does single-turn work, so this shows the
 * intended presentation as a clearly-labelled preview rather than fake data.
 */
export function TasksView() {
  return (
    <>
      <header className="work-head">
        <span className="crumb">Tasks</span>
        <span className="title">Task Workspace</span>
      </header>
      <div className="work-body">
        <div className="page">
          <div className="page-title">Tasks</div>
          <p className="page-lead">
            When Sable runs multi-step work — research, planning, tool execution — it will appear
            here as tracked tasks with live progress. No tasks are active yet.
          </p>

          <div className="group-label">Preview · illustrative</div>
          <div className="task-card" style={{ opacity: 0.55 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span className="dot warn" />
              <span style={{ fontSize: 15, fontWeight: 500 }}>Research RTX 5070 market</span>
              <span className="pill" style={{ marginLeft: "auto" }}>
                Running
              </span>
            </div>
            <div className="bar" style={{ marginTop: 16 }}>
              <i style={{ width: "82%" }} />
            </div>
            <div className="task-grid">
              <div>
                <div className="k">Status</div>
                <div className="v mono">████████░░ 82%</div>
              </div>
              <div>
                <div className="k">Current action</div>
                <div className="v">Comparing retailer pricing</div>
              </div>
              <div>
                <div className="k">Tools</div>
                <div className="v">Web Search · Browser</div>
              </div>
              <div>
                <div className="k">Est. completion</div>
                <div className="v mono">2m 14s</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
