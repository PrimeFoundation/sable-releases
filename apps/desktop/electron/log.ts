import { app } from "electron";
import fs from "node:fs";
import path from "node:path";

/**
 * Production logging for the desktop shell. Writes structured, leveled lines to a
 * file in the user-data dir (survives restarts, useful for diagnosing crashes)
 * and mirrors to the console in dev. Never throws — logging must not be able to
 * take the app down. Secrets are never passed here by callers.
 */
export type LogLevel = "DEBUG" | "INFO" | "WARN" | "ERROR" | "FATAL";

let stream: fs.WriteStream | null = null;
let filePath = "";
let lastError = "";

function ensure(): void {
  if (stream) return;
  try {
    const dir = path.join(app.getPath("userData"), "logs");
    fs.mkdirSync(dir, { recursive: true });
    filePath = path.join(dir, "sable.log");
    // Size-based rotation so the log can't grow without bound over long runs.
    try {
      if (fs.statSync(filePath).size > 5_000_000) fs.renameSync(filePath, path.join(dir, `sable-${Date.now()}.log`));
    } catch {
      /* no existing log */
    }
    stream = fs.createWriteStream(filePath, { flags: "a" });
    // Keep only the newest few rotated logs.
    const rotated = fs.readdirSync(dir).filter((f) => f.startsWith("sable-") && f.endsWith(".log")).sort();
    for (const f of rotated.slice(0, Math.max(0, rotated.length - 5))) {
      try {
        fs.unlinkSync(path.join(dir, f));
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* logging unavailable — degrade to console only */
  }
}

function safe(d: unknown): string {
  if (d === undefined) return "";
  try {
    return typeof d === "string" ? d : JSON.stringify(d);
  } catch {
    return String(d);
  }
}

export function log(level: LogLevel, msg: string, data?: unknown): void {
  ensure();
  const detail = safe(data);
  const line = `${new Date().toISOString()} ${level} ${msg}${detail ? " " + detail : ""}\n`;
  try {
    stream?.write(line);
  } catch {
    /* ignore */
  }
  if (level === "ERROR" || level === "FATAL") {
    lastError = `${new Date().toISOString()} ${msg}${detail ? " " + detail : ""}`;
    // eslint-disable-next-line no-console
    console.error(`[sable] ${level} ${msg}`, data ?? "");
  } else {
    // eslint-disable-next-line no-console
    console.log(`[sable] ${level} ${msg}`, data ?? "");
  }
}

export function logFilePath(): string {
  ensure();
  return filePath;
}
export function lastLoggedError(): string {
  return lastError;
}
export function closeLog(): void {
  try {
    stream?.end();
  } catch {
    /* ignore */
  }
  stream = null;
}
