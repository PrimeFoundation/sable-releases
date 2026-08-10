/**
 * The Forge's privileged implementation — Phase 1 codebase intelligence. Runs in
 * the Electron MAIN process (the "development environment", outside the sandbox)
 * with read-only filesystem access confined to the Sable repository. The tool
 * layer gates every call behind SELF_INSPECT. Later phases (modify/git/test/
 * build/deploy) extend this module, always through the permission boundary.
 */
import fs from "node:fs";
import path from "node:path";

const IGNORE = new Set([
  "node_modules",
  ".git",
  "dist",
  "dist-electron",
  "release",
  "build",
  "out",
  ".sable",
  "coverage",
  ".vite",
]);
const MAX_FILES = 6000;
const MAX_FILE_BYTES = 512 * 1024;
const MAX_READ_LINES = 600;

const LANG: Record<string, string> = {
  ".ts": "TypeScript",
  ".tsx": "TypeScript",
  ".js": "JavaScript",
  ".jsx": "JavaScript",
  ".mjs": "JavaScript",
  ".cjs": "JavaScript",
  ".py": "Python",
  ".rs": "Rust",
  ".go": "Go",
  ".java": "Java",
  ".c": "C",
  ".h": "C",
  ".cpp": "C++",
  ".cc": "C++",
  ".cs": "C#",
  ".rb": "Ruby",
  ".php": "PHP",
  ".swift": "Swift",
  ".kt": "Kotlin",
  ".css": "CSS",
  ".html": "HTML",
  ".json": "JSON",
  ".md": "Markdown",
  ".sh": "Shell",
  ".ps1": "PowerShell",
  ".sql": "SQL",
  ".yml": "YAML",
  ".yaml": "YAML",
  ".toml": "TOML",
};

/** Find the Sable repo root by walking up for a monorepo (packages + apps). */
function repoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, "packages")) && fs.existsSync(path.join(dir, "apps"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

function* walk(root: string): Generator<string> {
  const stack = [root];
  let count = 0;
  while (stack.length) {
    const dir = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (e.name.startsWith(".") && e.name !== ".gitignore" && e.name !== ".env.example") continue;
      if (IGNORE.has(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) stack.push(full);
      else if (e.isFile()) {
        if (++count > MAX_FILES) return;
        yield full;
      }
    }
  }
}

function rel(root: string, abs: string): string {
  return path.relative(root, abs).split(path.sep).join("/");
}

export function projectMap() {
  const root = repoRoot();
  const langs = new Map<string, number>();
  const moduleFiles = new Map<string, number>();
  let fileCount = 0;
  let tests = 0;

  for (const file of walk(root)) {
    fileCount++;
    const ext = path.extname(file).toLowerCase();
    const lang = LANG[ext];
    if (lang) langs.set(lang, (langs.get(lang) ?? 0) + 1);
    if (/\.(test|spec)\.[jt]sx?$/.test(file)) tests++;
    const r = rel(root, file);
    const top = r.split("/").slice(0, 2).join("/");
    moduleFiles.set(top, (moduleFiles.get(top) ?? 0) + 1);
  }

  const packages: { name: string; path: string; description?: string }[] = [];
  for (const pkgPath of ["package.json", "packages/core/package.json", "packages/shared/package.json", "apps/desktop/package.json"]) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(root, pkgPath), "utf8")) as {
        name?: string;
        description?: string;
        scripts?: Record<string, string>;
      };
      packages.push({ name: pkg.name ?? pkgPath, path: pkgPath, description: pkg.description });
    } catch {
      /* absent */
    }
  }

  let buildScripts: string[] = [];
  try {
    const rootPkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as {
      scripts?: Record<string, string>;
    };
    buildScripts = Object.keys(rootPkg.scripts ?? {});
  } catch {
    /* none */
  }

  const languages = [...langs.entries()].sort((a, b) => b[1] - a[1]).map(([language, files]) => ({ language, files }));
  const modules = [...moduleFiles.entries()]
    .filter(([p]) => p.startsWith("packages/") || p.startsWith("apps/"))
    .sort((a, b) => b[1] - a[1])
    .map(([p, files]) => ({ path: p, files }));

  const summary =
    `Sable is a ${languages[0]?.language ?? "TypeScript"} monorepo with ${packages.length} packages, ` +
    `${fileCount} source files, and ${tests} test files across ${modules.length} modules.`;

  return { root, languages, packages, modules, tests, buildScripts, fileCount, summary };
}

export function search(query: string, opts?: { glob?: string; limit?: number }) {
  const root = repoRoot();
  const limit = Math.min(opts?.limit ?? 40, 100);
  let re: RegExp;
  try {
    re = new RegExp(query, "i");
  } catch {
    re = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  }
  const hits: { path: string; line: number; text: string }[] = [];
  for (const file of walk(root)) {
    if (hits.length >= limit) break;
    const r = rel(root, file);
    if (opts?.glob && !r.includes(opts.glob.replace(/\*/g, ""))) continue;
    if (!LANG[path.extname(file).toLowerCase()]) continue;
    let content: string;
    try {
      const stat = fs.statSync(file);
      if (stat.size > MAX_FILE_BYTES) continue;
      content = fs.readFileSync(file, "utf8");
    } catch {
      continue;
    }
    const lines = content.split("\n");
    for (let i = 0; i < lines.length && hits.length < limit; i++) {
      if (re.test(lines[i]!)) hits.push({ path: r, line: i + 1, text: lines[i]!.trim().slice(0, 200) });
    }
  }
  return hits;
}

export function readSource(p: string, opts?: { start?: number; end?: number }) {
  const root = repoRoot();
  const abs = path.resolve(root, p);
  if (!abs.startsWith(root + path.sep) && abs !== root) throw new Error("Path is outside the repository");
  const stat = fs.statSync(abs);
  if (stat.size > MAX_FILE_BYTES) throw new Error("File too large to read");
  const all = fs.readFileSync(abs, "utf8").split("\n");
  const start = Math.max(1, opts?.start ?? 1);
  const end = Math.min(all.length, opts?.end ?? start + MAX_READ_LINES - 1);
  const slice = all.slice(start - 1, Math.min(end, start - 1 + MAX_READ_LINES));
  return {
    path: rel(root, abs),
    content: slice.join("\n"),
    lines: all.length,
    truncated: end - start + 1 > MAX_READ_LINES || (opts?.end ?? all.length) < all.length,
  };
}

export function listFiles(glob?: string) {
  const root = repoRoot();
  const out: string[] = [];
  const needle = glob?.replace(/\*/g, "");
  for (const file of walk(root)) {
    const r = rel(root, file);
    if (!needle || r.includes(needle)) out.push(r);
    if (out.length >= 2000) break;
  }
  return out;
}
