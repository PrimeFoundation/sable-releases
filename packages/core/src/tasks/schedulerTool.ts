import { z } from "zod";
import { Permission } from "@sable/shared";
import type { Tool, ToolResult } from "../tools/Tool.js";
import type { Schedule, NotifyPolicy } from "./Scheduler.js";

export interface Schedulable {
  scheduleTask(label: string, prompt: string, schedule: Schedule, notify?: NotifyPolicy): { id: string; nextRun: number };
}

/**
 * Lets Sable schedule its own future work from a conversation — "remind me every
 * morning", "check the deploy in an hour", "every Sunday look for developments".
 * Creating a standing schedule is a MODIFY-level action (it changes future
 * behavior), so it is gated. When the task fires it runs as a fresh turn, so Sable
 * re-evaluates the current situation rather than replaying this moment.
 */
export class ScheduleTaskTool implements Tool<{
  label: string;
  prompt: string;
  kind: "once" | "interval" | "daily" | "weekly";
  atISO?: string;
  everyMinutes?: number;
  day?: number;
  hour?: number;
  minute?: number;
  notify?: NotifyPolicy;
}> {
  name = "schedule_task";
  description =
    "Schedule a future or recurring task for Sable to run on its own. `prompt` is what Sable should do when it " +
    "fires. Use kind='once' with atISO (ISO timestamp); kind='interval' with everyMinutes; kind='daily' with " +
    "hour+minute (24h local time); or kind='weekly' with day (0=Sunday … 6=Saturday) + hour+minute. " +
    "Optional `notify` controls interruption: 'always' (default), 'on-failure' (only ping if the run errors), or " +
    "'silent' (log only — use for quiet monitoring). Example: a daily 8am briefing, or 'every Sunday review the project'.";
  permissions = [Permission.MODIFY];
  schema = z.object({
    label: z.string(),
    prompt: z.string(),
    kind: z.enum(["once", "interval", "daily", "weekly"]),
    atISO: z.string().optional(),
    everyMinutes: z.number().positive().optional(),
    day: z.number().int().min(0).max(6).optional(),
    hour: z.number().int().min(0).max(23).optional(),
    minute: z.number().int().min(0).max(59).optional(),
    notify: z.enum(["always", "on-change", "on-failure", "silent"]).optional(),
  });
  constructor(private readonly host: Schedulable) {}

  async execute(input: {
    label: string;
    prompt: string;
    kind: "once" | "interval" | "daily" | "weekly";
    atISO?: string;
    everyMinutes?: number;
    day?: number;
    hour?: number;
    minute?: number;
    notify?: NotifyPolicy;
  }): Promise<ToolResult> {
    let schedule: Schedule;
    if (input.kind === "once") {
      const at = input.atISO ? Date.parse(input.atISO) : NaN;
      if (!Number.isFinite(at)) return { ok: false, error: "kind='once' needs a valid atISO timestamp." };
      schedule = { kind: "once", at };
    } else if (input.kind === "interval") {
      if (!input.everyMinutes) return { ok: false, error: "kind='interval' needs everyMinutes." };
      schedule = { kind: "interval", everyMs: input.everyMinutes * 60_000 };
    } else if (input.kind === "daily") {
      if (input.hour == null || input.minute == null) return { ok: false, error: "kind='daily' needs hour and minute." };
      schedule = { kind: "daily", hour: input.hour, minute: input.minute };
    } else {
      if (input.day == null || input.hour == null || input.minute == null) {
        return { ok: false, error: "kind='weekly' needs day (0-6), hour and minute." };
      }
      schedule = { kind: "weekly", day: input.day, hour: input.hour, minute: input.minute };
    }
    const { id, nextRun } = this.host.scheduleTask(input.label, input.prompt, schedule, input.notify);
    return { ok: true, data: { id, label: input.label, nextRun: new Date(nextRun).toISOString() } };
  }
}
