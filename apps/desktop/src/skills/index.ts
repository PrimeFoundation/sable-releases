/**
 * Bundled skill/persona catalog. These markdown definitions are ingested by
 * Sable's SkillRegistry and injected into agents when relevant. Curated from:
 *  - karpathy-skills (github.com/multica-ai/andrej-karpathy-skills, MIT)
 *  - agency-agents  (github.com/msitarzewski/agency-agents, MIT)
 * See NOTICE for attribution. Drop more .md files in these folders to extend.
 */
const karpathy = import.meta.glob("./karpathy/*.md", { query: "?raw", import: "default", eager: true });
const agency = import.meta.glob("./agency/*.md", { query: "?raw", import: "default", eager: true });

const KNOWN_DIVISIONS = ["engineering", "design", "product", "testing", "security", "marketing"];

function divisionFromPath(path: string): string {
  const base = path.split("/").pop()?.replace(/\.md$/, "") ?? "";
  const first = base.split("-")[0] ?? "";
  return KNOWN_DIVISIONS.includes(first) ? first : "specialist";
}

export const bundledSkills: { raw: string; source?: string }[] = [
  ...Object.values(karpathy).map((raw) => ({ raw: raw as string, source: "guidelines" })),
  ...Object.entries(agency).map(([path, raw]) => ({ raw: raw as string, source: divisionFromPath(path) })),
];
