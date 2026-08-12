import { app } from "electron";
import fs from "node:fs";
import path from "node:path";
import { DEFAULT_VOICE_CONFIG, type VoiceConfig } from "./types.js";

/** Voice config lives in a small JSON under userData — owner-editable, persisted. */
function configPath(): string {
  return path.join(app.getPath("userData"), "voices", "config.json");
}

export function loadVoiceConfig(): VoiceConfig {
  try {
    const raw = JSON.parse(fs.readFileSync(configPath(), "utf8")) as Partial<VoiceConfig>;
    return { ...DEFAULT_VOICE_CONFIG, ...raw };
  } catch {
    return { ...DEFAULT_VOICE_CONFIG };
  }
}

export function saveVoiceConfig(cfg: Partial<VoiceConfig>): VoiceConfig {
  const merged = { ...loadVoiceConfig(), ...cfg };
  try {
    fs.mkdirSync(path.dirname(configPath()), { recursive: true });
    fs.writeFileSync(configPath(), JSON.stringify(merged, null, 2));
  } catch {
    /* best effort — falls back to defaults next load */
  }
  return merged;
}
