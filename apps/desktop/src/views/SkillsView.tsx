import type { Skill } from "@sable/core";

const LABELS: Record<string, string> = {
  guidelines: "Guidelines",
  engineering: "Engineering",
  design: "Design",
  product: "Product",
  testing: "Testing",
  security: "Security",
  marketing: "Marketing",
  specialist: "Specialists",
};
const ORDER = ["guidelines", "engineering", "design", "product", "testing", "security", "marketing", "specialist"];

export function SkillsView({ skills }: { skills: Skill[] }) {
  const groups = new Map<string, Skill[]>();
  for (const s of skills) {
    const g = s.source && LABELS[s.source] ? s.source : "specialist";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(s);
  }
  const ordered = ORDER.filter((g) => groups.has(g));

  return (
    <>
      <header className="work-head">
        <span className="crumb">Skills</span>
        <span className="title">Skills & Personas</span>
        <span className="pill" style={{ marginLeft: "auto" }}>{skills.length} loaded</span>
      </header>
      <div className="work-body">
        <div className="page">
          <div className="page-title">Skills & Personas</div>
          <p className="page-lead">
            Reusable, data-driven capabilities. Sable automatically applies the most relevant ones to
            each request — pulling in a specialist's approach without new code. Add more by dropping{" "}
            <span className="mono">SKILL.md</span> / agent files into the catalog.
          </p>

          {ordered.map((g) => (
            <div key={g}>
              <div className="group-label">{LABELS[g]} · {groups.get(g)!.length}</div>
              <div className="grid two">
                {groups.get(g)!.map((s) => (
                  <div className="card" key={s.name}>
                    <div className="card-head">
                      <span className="nm">{s.emoji ? `${s.emoji} ` : ""}{s.name}</span>
                    </div>
                    <p>{s.description}</p>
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
