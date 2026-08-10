import { createId, now } from "@sable/shared";
import type { EventBus } from "../events/EventBus.js";

export type TaskStatus = "pending" | "running" | "completed" | "failed";

export interface Task {
  id: string;
  label: string;
  status: TaskStatus;
  createdAt: number;
  updatedAt: number;
}

/**
 * Minimal task ledger. In v0.1 a "turn" is a task; later this tracks long-
 * running, multi-step agent work. Emits TASK_CREATED / TASK_COMPLETED.
 */
export class TaskManager {
  private readonly tasks = new Map<string, Task>();

  constructor(private readonly events: EventBus) {}

  create(label: string, traceId?: string): Task {
    const task: Task = {
      id: createId("task"),
      label,
      status: "running",
      createdAt: now(),
      updatedAt: now(),
    };
    this.tasks.set(task.id, task);
    this.events.emit("TASK_CREATED", { id: task.id, label }, traceId);
    return task;
  }

  finish(id: string, status: "completed" | "failed", traceId?: string): void {
    const task = this.tasks.get(id);
    if (!task) return;
    task.status = status;
    task.updatedAt = now();
    this.events.emit("TASK_COMPLETED", { id, status }, traceId);
  }

  list(): Task[] {
    return [...this.tasks.values()];
  }
}
