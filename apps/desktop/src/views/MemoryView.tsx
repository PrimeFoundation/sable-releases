import type { MemoryEntry } from "@sable/core";

const LABELS: Record<string, string> = {
  identity: "Identity",
  preference: "Preferences",
  goal: "Goals",
  project: "Projects",
  relationship: "Relationships",
  event: "Events",
  skill: "Skills",
  fact: "Facts",
  other: "Other",
};
const ORDER = ["identity", "preference", "goal", "project", "relationship", "event", "skill", "fact", "other"];

export function MemoryView({ memories }: { memories: MemoryEntry[] }) {
  const groups = new Map<string, MemoryEntry[]>();
  for (const m of memories) {
    const k = LABELS[m.category] ? m.category : "other";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(m);
  }
  const ordered = ORDER.filter((c) => groups.has(c));

  return (
    <>
      <header className="work-head">
        <span className="crumb">Memory</span>
        <span className="title">Long-term Memory</span>
        <span className="pill" style={{ marginLeft: "auto" }}>
          {memories.length} entries
        </span>
      </header>
      <div className="work-body">
        <div className="page">
          <div className="page-title">What Sable knows about you</div>
          <p className="page-lead">
            Sable learns continuously and <b>never forgets on its own</b> — memory is permanent. To
            change it, use an owner admin command in any session:{" "}
            <span className="mono">/admin &lt;key&gt; forget &lt;text&gt;</span> or{" "}
            <span className="mono">wipe memory</span>.
          </p>

          {memories.length === 0 && (
            <div className="empty-state">
              Nothing learned yet. Tell Sable about yourself and it will remember across sessions.
            </div>
          )}

          {ordered.map((cat) => (
            <div key={cat}>
              <div className="group-label">
                {LABELS[cat]} · {groups.get(cat)!.length}
              </div>
              <div>
                {groups.get(cat)!.map((m) => (
                  <div className="mem-row" key={m.id}>
                    <span className="mem-cat">{cat}</span>
                    <span className="mem-text">{m.text}</span>
                    <span className={`vis vis-${m.visibility}`}>{m.visibility}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
