interface AgentInfo {
  id: string;
  name: string;
  description: string;
  capabilities: string[];
}

/** Capabilities Sable is designed to grow into. Registered ones read as READY. */
const ROADMAP: { id: string; name: string; description: string }[] = [
  { id: "research", name: "Research Agent", description: "Gathers, cross-checks, and synthesizes information from many sources." },
  { id: "coding", name: "Coding Agent", description: "Reads, writes, and refactors code, and runs builds and tests." },
  { id: "computer", name: "Computer Agent", description: "Operates the machine and applications autonomously, acting within its bounds and touching only what a task needs." },
  { id: "planning", name: "Planning Agent", description: "Decomposes goals into ordered, trackable multi-step tasks." },
];

export function AgentsView({ agents }: { agents: AgentInfo[] }) {
  const registered = new Set(agents.map((a) => a.id));
  const future = ROADMAP.filter((r) => !registered.has(r.id));

  return (
    <>
      <header className="work-head">
        <span className="crumb">Agents</span>
        <span className="title">Capabilities</span>
      </header>
      <div className="work-body">
        <div className="page">
          <div className="page-title">Agents</div>
          <p className="page-lead">
            Agents are Sable's capabilities — one intelligence expressed through many specialized
            skills, not separate chatbots.
          </p>

          <div className="group-label">Online</div>
          <div className="grid two">
            {agents.map((a) => (
              <div className="card" key={a.id}>
                <div className="card-head">
                  <span className="nm">{a.name}</span>
                  <span className="st">
                    <span className="dot ok" /> Ready
                  </span>
                </div>
                <p>{a.description}</p>
                {a.capabilities.length > 0 && (
                  <div className="chips">
                    {a.capabilities.map((c) => (
                      <span className="chip" key={c}>
                        {c}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="group-label">Planned</div>
          <div className="grid two">
            {future.map((a) => (
              <div className="card" key={a.id} style={{ opacity: 0.6 }}>
                <div className="card-head">
                  <span className="nm">{a.name}</span>
                  <span className="st">
                    <span className="dot idle" /> Planned
                  </span>
                </div>
                <p>{a.description}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
