import { createId } from "@sable/shared";

/**
 * Event triggers: "when X happens, tell me." The proactive counterpart to the
 * scheduler (which fires on time). Deliberately SAFE by construction — a trigger
 * only produces a NOTIFICATION, never runs a turn, and may only watch events
 * that Sable does NOT itself generate while notifying (no USER_MESSAGE/MODEL_*),
 * so a trigger can never cause a feedback loop. Plus a per-trigger cooldown.
 */

/** The only events a trigger may watch — none of which a notification re-emits. */
export const TRIGGERABLE_EVENTS = [
  "SENTINEL_ISSUE",
  "DEPLOY_APPLIED",
  "DEPLOY_ROLLED_BACK",
  "AUTO_REPAIR_DONE",
  "MEMORY_STORED",
  "TASK_COMPLETED",
  "ERROR",
] as const;
export type TriggerableEvent = (typeof TRIGGERABLE_EVENTS)[number];

export function isTriggerable(eventType: string): eventType is TriggerableEvent {
  return (TRIGGERABLE_EVENTS as readonly string[]).includes(eventType);
}

export interface Trigger {
  id: string;
  label: string;
  eventType: TriggerableEvent;
  /** Optional substring the event's text must contain to fire. */
  contains?: string;
  /** The notification message shown when it fires. */
  message: string;
  enabled: boolean;
  cooldownMs: number;
  lastFired?: number;
}

export class TriggerRegistry {
  private triggers = new Map<string, Trigger>();

  constructor(snapshot?: Trigger[]) {
    for (const t of snapshot ?? []) this.triggers.set(t.id, t);
  }

  add(label: string, eventType: TriggerableEvent, message: string, opts?: { contains?: string; cooldownMs?: number }): Trigger {
    const t: Trigger = {
      id: createId("trig"),
      label,
      eventType,
      contains: opts?.contains,
      message,
      enabled: true,
      cooldownMs: opts?.cooldownMs ?? 60_000,
    };
    this.triggers.set(t.id, t);
    return t;
  }

  remove(id: string): boolean {
    return this.triggers.delete(id);
  }
  setEnabled(id: string, enabled: boolean): void {
    const t = this.triggers.get(id);
    if (t) t.enabled = enabled;
  }
  list(): Trigger[] {
    return [...this.triggers.values()];
  }
  snapshot(): Trigger[] {
    return this.list();
  }
  load(snapshot: Trigger[]): void {
    this.triggers.clear();
    for (const t of snapshot ?? []) this.triggers.set(t.id, t);
  }

  /**
   * The triggers that fire for an event, honoring the substring filter and each
   * trigger's cooldown. Marks them fired at `now`.
   */
  matching(eventType: string, text: string, now: number): Trigger[] {
    const fired: Trigger[] = [];
    const hay = text.toLowerCase();
    for (const t of this.triggers.values()) {
      if (!t.enabled || t.eventType !== eventType) continue;
      if (t.contains && !hay.includes(t.contains.toLowerCase())) continue;
      if (t.lastFired != null && now - t.lastFired < t.cooldownMs) continue;
      t.lastFired = now;
      fired.push(t);
    }
    return fired;
  }
}
