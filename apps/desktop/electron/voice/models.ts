import { app } from "electron";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Resolves where the neural voice models live. Same precedence idea as Piper's
 * resolver: an explicit env override, then the user-data dir (models the owner
 * added), then the bundled resources dir (what ships), and finally the dev
 * checkout under <repo>/models. The first candidate that actually contains the
 * engine's asset wins; callers report "not installed" when none do.
 */

/** Candidate roots for a given engine subfolder, highest precedence first. */
function roots(engineDir: string): string[] {
  const out: string[] = [];
  if (process.env.SABLE_VOICES_DIR) out.push(path.join(process.env.SABLE_VOICES_DIR, engineDir));
  out.push(path.join(app.getPath("userData"), "voices", engineDir));
  out.push(
    app.isPackaged
      ? path.join(process.resourcesPath, "voices", engineDir)
      // __dirname is apps/desktop/dist-electron at runtime; resources is one up.
      : path.join(__dirname, "..", "resources", "voices", engineDir),
  );
  // Dev checkout: <repo>/models/<...>. dist-electron → desktop → apps → repo root.
  out.push(path.join(__dirname, "..", "..", "..", "models", engineDir));
  return out;
}

/** First root that contains every required relative file; null if none complete. */
export function resolveEngineDir(engineDir: string, required: string[]): string | null {
  for (const r of roots(engineDir)) {
    if (required.every((f) => fs.existsSync(path.join(r, f)))) return r;
  }
  return null;
}

/** For diagnostics: which required files are missing, and where we looked. */
export function missingReport(engineDir: string, required: string[]): { searched: string[]; missing: string[] } {
  const searched = roots(engineDir);
  // Report against the most-likely (last, dev) or first existing dir.
  const base = searched.find((r) => fs.existsSync(r)) ?? searched[searched.length - 1]!;
  const missing = required.filter((f) => !fs.existsSync(path.join(base, f)));
  return { searched, missing };
}
