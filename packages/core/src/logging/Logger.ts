import { redact } from "@sable/shared";

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogEntry {
  level: LogLevel;
  event: string;
  time: number;
  data?: Record<string, unknown>;
}

export interface LogSink {
  write(entry: LogEntry): void;
}

/** Default sink: pretty console line, secrets redacted. */
export class ConsoleSink implements LogSink {
  write(entry: LogEntry): void {
    const stamp = new Date(entry.time).toISOString();
    const line = `[${stamp}] ${entry.level.toUpperCase().padEnd(5)} ${entry.event}`;
    const fn =
      entry.level === "error"
        ? console.error
        : entry.level === "warn"
          ? console.warn
          : console.log;
    if (entry.data) fn(line, entry.data);
    else fn(line);
  }
}

/**
 * Structured logger. Every log is an {event, data} pair rather than a free
 * string, so logs stay queryable. Values are redacted to keep secrets out.
 */
export class Logger {
  private readonly sinks: LogSink[];
  private readonly buffer: LogEntry[] = [];
  private readonly maxBuffer = 1000;

  constructor(sinks: LogSink[] = [new ConsoleSink()]) {
    this.sinks = sinks;
  }

  private emit(level: LogLevel, event: string, data?: Record<string, unknown>): void {
    const entry: LogEntry = {
      level,
      event,
      time: Date.now(),
      data: data ? (redact(data) as Record<string, unknown>) : undefined,
    };
    this.buffer.push(entry);
    if (this.buffer.length > this.maxBuffer) this.buffer.shift();
    for (const sink of this.sinks) sink.write(entry);
  }

  debug(event: string, data?: Record<string, unknown>): void {
    this.emit("debug", event, data);
  }
  info(event: string, data?: Record<string, unknown>): void {
    this.emit("info", event, data);
  }
  warn(event: string, data?: Record<string, unknown>): void {
    this.emit("warn", event, data);
  }
  error(event: string, data?: Record<string, unknown>): void {
    this.emit("error", event, data);
  }

  recent(): readonly LogEntry[] {
    return this.buffer;
  }
}
