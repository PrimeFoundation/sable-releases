import { z } from "zod";
import { Permission } from "@sable/shared";
import type { Tool, ToolResult } from "../tools/Tool.js";
import type { Schedule } from "./Scheduler.js";

export interface Schedulable {
  scheduleTask(label: string, prompt: string, schedule: Schedule): { id: string; nextRun: number };
}

/**
 * Lets Sable schedule its own future work from a conversation — "remind me every
 * morning", "check the deploy in an hour". Creating a standing schedule is a
 * MODIFY-level action (it changes future behavior), so it is gated.
 */
export class ScheduleTaskTool implements Tool<{
  label: string;
  prompt: string;
  kind: "once" | "interval" | "daily";
  atISO?: string;
  everyMinutes?: number;
  hour?: number;
  minute?: number;
}> {
  name = "schedule_task";
  description =
    "Schedule a future or recurring task for Sable to run on its own. `prompt` is what Sable should do when it " +
    "fires. Use kind='once' with atISO (ISO timestamp), kind='interval' with everyMinutes, or kind='daily' with " +
    "hour+minute (24h local time). Example: a daily 8am briefing.";
  permissions = [Permission.MODIFY];
  schema = z.object({
    label: z.string(),
    prompt: z.string(),
    kind: z.enum(["once", "interval", "daily"]),
    atISO: z.string().optional(),
    everyMinutes: z.number().positive().optional(),
    hour: z.number().int().min(0).max(23).optional(),
    minute: z.number().int().min(0).max(59).optional(),
  });
  constructor(private readonly host: Schedulable) {}

  async execute(input: {
    label: string;
    prompt: string;
    kind: "once" | "interval" | "daily";
    atISO?: string;
    everyMinutes?: number;
    hour?: number;
    minute?: number;
  }): Promise<ToolResult> {
    let schedule: Schedule;
    if (input.kind === "once") {
      const at = input.atISO ? Date.parse(input.atISO) : NaN;
      if (!Number.isFinite(at)) return { ok: false, error: "kind='once' needs a valid atISO timestamp." };
      schedule = { kind: "once", at };
    } else if (input.kind === "interval") {
      if (!input.everyMinutes) return { ok: false, error: "kind='interval' needs everyMinutes." };
      schedule = { kind: "interval", everyMs: input.everyMinutes * 60_000 };
    } else {
      if (input.hour == null || input.minute == null) return { ok: false, error: "kind='daily' needs hour and minute." };
      schedule = { kind: "daily", hour: input.hour, minute: input.minute };
    }
    const { id, nextRun } = this.host.scheduleTask(input.label, input.prompt, schedule);
    return { ok: true, data: { id, label: input.label, nextRun: new Date(nextRun).toISOString() } };
  }
}
