interface ToolInfo {
  name: string;
  description: string;
  permissions: string[];
}

export function ToolsView({ tools }: { tools: ToolInfo[] }) {
  return (
    <>
      <header className="work-head">
        <span className="crumb">Tools</span>
        <span className="title">Tool Registry</span>
        <span className="pill" style={{ marginLeft: "auto" }}>
          {tools.length} registered
        </span>
      </header>
      <div className="work-body">
        <div className="page">
          <div className="page-title">Tools</div>
          <p className="page-lead">
            Tools are Sable's ability to act. Every tool declares the permissions it needs up front;
            the permission system enforces them before any tool runs. Nothing inherits unrestricted
            access.
          </p>

          <div className="grid">
            {tools.map((t) => (
              <div className="card" key={t.name}>
                <div className="card-head">
                  <span className="nm mono">{t.name}</span>
                  <span className="st">
                    <span className="dot ok" /> Available
                  </span>
                </div>
                <p>{t.description}</p>
                <div className="chips">
                  {t.permissions.map((p) => (
                    <span className="chip" key={p}>
                      {p}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
