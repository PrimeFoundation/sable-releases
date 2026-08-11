/**
 * Ranking for a command palette. Pure so it's testable and reusable; the React
 * palette provides the commands and runs the selected one. Every query term must
 * match (AND); matches on the title outrank matches on keywords, and a title
 * prefix outranks a mid-title hit.
 */
export interface Command {
  id: string;
  title: string;
  keywords?: string[];
}

function termScore(cmd: Command, term: string): number {
  const title = cmd.title.toLowerCase();
  if (title.startsWith(term)) return 3;
  if (title.includes(term)) return 2;
  if ((cmd.keywords ?? []).some((k) => k.toLowerCase().includes(term))) return 1;
  return 0;
}

export function filterCommands<T extends Command>(commands: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return commands;
  const terms = q.split(/\s+/).filter(Boolean);
  const scored: Array<{ cmd: T; score: number }> = [];
  for (const cmd of commands) {
    let total = 0;
    let allMatch = true;
    for (const term of terms) {
      const s = termScore(cmd, term);
      if (s === 0) { allMatch = false; break; }
      total += s;
    }
    if (allMatch) scored.push({ cmd, score: total });
  }
  return scored.sort((a, b) => b.score - a.score).map((x) => x.cmd);
}
