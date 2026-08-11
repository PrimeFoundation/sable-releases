import { z } from "zod";
import { Permission } from "@sable/shared";
import type { Tool, ToolResult } from "../tools/Tool.js";
import { TRIGGERABLE_EVENTS, type TriggerableEvent } from "./TriggerRegistry.js";

export interface Triggerable {
  addTrigger(label: string, eventType: TriggerableEvent, message: string, opts?: { contains?: string }): { id: string };
}

/**
 * Lets Sable set up an event trigger — "when a self-check fails, tell me." Safe
 * by construction (notify-only, whitelisted events), but creating a standing rule
 * changes future behavior, so it is MODIFY-gated.
 */
export class CreateTriggerTool implements Tool<{
  label: string;
  eventType: TriggerableEvent;
  message: string;
  contains?: string;
}> {
  name = "create_trigger";
  description =
    "Create a notification trigger: when a system event happens, Sable notifies the owner. eventType is one of " +
    `${TRIGGERABLE_EVENTS.join(", ")}. Optional 'contains' filters to events whose text includes a substring. ` +
    "message is what the owner sees. Use for proactive alerts (e.g. notify on a failed self-check).";
  permissions = [Permission.MODIFY];
  schema = z.object({
    label: z.string(),
    eventType: z.enum(TRIGGERABLE_EVENTS),
    message: z.string(),
    contains: z.string().optional(),
  });
  constructor(private readonly host: Triggerable) {}

  async execute(input: { label: string; eventType: TriggerableEvent; message: string; contains?: string }): Promise<ToolResult> {
    const { id } = this.host.addTrigger(input.label, input.eventType, input.message, { contains: input.contains });
    return { ok: true, data: { id, label: input.label, on: input.eventType } };
  }
}
