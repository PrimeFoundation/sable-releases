import { createId, now } from "@sable/shared";
import type { SableEvent } from "@sable/shared";
import type { EventBus } from "../events/EventBus.js";

export type TaskStatus = "running" | "completed" | "failed";

export interface TaskStep {
  at: number;
  kind: string;
  detail: string;
}

export interface Task {
  id: string;
  traceId: string;
  label: string;
  status: TaskStatus;
  createdAt: number;
  updatedAt: number;
  currentAction: string;
  tools: string[];
  steps: TaskStep[];
}

const MAX_TASKS = 60;
const MAX_STEPS = 40;

/**
 * Tracks each unit of work as an observable task with a live step timeline,
 * built by correlating events by traceId. A chat turn — model → tools → answer
 * — is the smallest task today; longer multi-step agent jobs use the same shape.
 * This is what makes the Tasks view show what Sable is actually doing.
 */
export class TaskManager {
  private readonly tasks: Task[] = [];
  private readonly byTrace = new Map<string, Task>();

  constructor(private readonly events: EventBus) {
    this.events.onAny((e) => this.record(e));
  }

  create(label: string, traceId?: string): Task {
    const id = createId("task");
    const trace = traceId ?? id;
    const task: Task = {
      id,
      traceId: trace,
      label: label || "Task",
      status: "running",
      createdAt: now(),
      updatedAt: now(),
      currentAction: "Starting…",
      tools: [],
      steps: [],
    };
    this.tasks.unshift(task);
    this.byTrace.set(trace, task);
    if (this.tasks.length > MAX_TASKS) {
      const dropped = this.tasks.pop();
      if (dropped) this.byTrace.delete(dropped.traceId);
    }
    this.events.emit("TASK_CREATED", { id, label: task.label }, trace);
    return task;
  }

  finish(id: string, status: "completed" | "failed", traceId?: string): void {
    const task = this.tasks.find((t) => t.id === id);
    if (!task) return;
    task.status = status;
    task.updatedAt = now();
    task.currentAction = status === "completed" ? "Completed" : "Failed";
    this.events.emit("TASK_COMPLETED", { id, status }, traceId ?? task.traceId);
  }

  list(): Task[] {
    return [...this.tasks];
  }

  activeCount(): number {
    return this.tasks.filter((t) => t.status === "running").length;
  }

  /** Fold an event into its task's timeline, if it belongs to one. */
  private record(e: SableEvent): void {
    if (!e.traceId) return;
    const task = this.byTrace.get(e.traceId);
    if (!task || task.status !== "running") return;
    const p = (e.payload ?? {}) as Record<string, unknown>;
    const detail = describe(e.type, p);
    if (!detail) return;

    task.steps.push({ at: e.timestamp, kind: e.type, detail });
    if (task.steps.length > MAX_STEPS) task.steps.shift();
    task.currentAction = detail;
    task.updatedAt = e.timestamp;

    if (e.type === "TOOL_STARTED" && typeof p.tool === "string" && !task.tools.includes(p.tool)) {
      task.tools.push(p.tool);
    }
  }
}

function describe(type: string, p: Record<string, unknown>): string | null {
  switch (type) {
    case "USER_MESSAGE":
      return "Received request";
    case "MEMORY_RETRIEVED":
      return "Assembled context";
    case "MODEL_REQUEST":
      return "Consulting the model";
    case "MODEL_RESPONSE":
      return "Model responded";
    case "PERMISSION_REQUESTED":
      return `Awaiting approval: ${String(p.permission ?? "")}`;
    case "PERMISSION_DECIDED":
      return `Permission ${p.granted ? "granted" : "denied"}`;
    case "TOOL_STARTED":
      return `Using tool: ${String(p.tool ?? "")}`;
    case "TOOL_COMPLETED":
      return `Finished tool: ${String(p.tool ?? "")}`;
    case "TOOL_FAILED":
      return `Tool failed: ${String(p.tool ?? "")}`;
    case "ERROR":
      return `Error: ${String(p.error ?? "")}`;
    default:
      return null;
  }
}
