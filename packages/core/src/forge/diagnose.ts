/**
 * Failure-output parsing for self-repair (Phase 4). Turns raw tsc/vitest output
 * into concrete "start here" file references so Sable can go straight from a
 * detected failure to reading the code that caused it, instead of re-searching
 * the whole repo. Pure and deterministic — no model, no I/O.
 */

export interface CodeReference {
  path: string;
  line?: number;
  /** True for *.test / *.spec files — usually the assertion site, not the bug. */
  isTest?: boolean;
}

function isTestPath(path: string): boolean {
  return /\.(test|spec)\.[jt]sx?$/.test(path) || /(^|\/)(test|tests|__tests__)\//.test(path);
}

/** Normalize a matched path to a repo-relative, forward-slashed form. */
function normalizeRef(raw: string): string {
  let p = raw.replace(/\\/g, "/");
  // Prefer the repo-relative tail if an absolute path leaked in.
  const m = p.match(/(?:packages|apps)\/.*/);
  if (m) p = m[0];
  return p.replace(/^\.\//, "");
}

/**
 * Extract file references (path + optional line) from compiler/test output.
 * Handles the common shapes:
 *   tsc:      packages/x/foo.ts(12,5): error TS...
 *   tsc:      packages/x/foo.ts:12:5 - error TS...
 *   vitest:   FAIL  packages/x/foo.test.ts
 *   stack:    ❯ packages/x/foo.ts:45:12   /   at fn (/abs/.../foo.ts:45:12)
 * Deduplicated by path, keeping the first line seen for each. Ordered by first
 * appearance so the most relevant (usually first-reported) file leads.
 */
export function extractReferences(output: string): CodeReference[] {
  const byPath = new Map<string, number | undefined>();
  const order: string[] = [];
  const note = (rawPath: string, line?: number) => {
    const path = normalizeRef(rawPath);
    if (!path.includes("/")) return; // ignore bare filenames with no location
    if (!byPath.has(path)) {
      byPath.set(path, line);
      order.push(path);
    } else if (byPath.get(path) === undefined && line !== undefined) {
      byPath.set(path, line);
    }
  };

  const ext = "(?:ts|tsx|js|jsx|mjs|cjs)";
  // path.ts(line,col)  or  path.ts:line:col  or  path.ts:line
  const withLoc = new RegExp(`([A-Za-z]:)?[\\w./\\\\-]+\\.${ext}[(:](\\d+)`, "g");
  for (const mtch of output.matchAll(withLoc)) {
    const full = mtch[0];
    const line = Number(mtch[2]);
    const path = full.replace(/[(:]\d+$/, "");
    note(path, Number.isFinite(line) ? line : undefined);
  }
  // Locationless references (FAIL <file>, ❯ <file>) — still useful as a lead.
  const bare = new RegExp(`(?:FAIL|PASS|❯|✗|×|at\\s|Error in\\s|in\\s)\\s*([\\w./\\\\-]+\\.${ext})(?![\\w(:.])`, "g");
  for (const mtch of output.matchAll(bare)) note(mtch[1]);

  return order.map((path) => ({ path, line: byPath.get(path), isTest: isTestPath(path) }));
}

/**
 * Order references so the likely BUG site leads: source files before test/spec
 * files. When a test fails, the assertion is in the test but the defect is
 * usually in the source it exercises — so self-repair should read source first.
 */
export function primarySuspects(refs: CodeReference[]): CodeReference[] {
  return [...refs].sort((a, b) => Number(a.isTest ?? false) - Number(b.isTest ?? false));
}
