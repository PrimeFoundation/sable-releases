import type { ToolSpec } from "@sable/shared";
import type { EventBus } from "../events/EventBus.js";
import type { PermissionManager } from "../permissions/PermissionManager.js";
import { toToolSpec, type Tool, type ToolContext, type ToolResult } from "./Tool.js";

/**
 * Registry + guarded executor for tools. Enforces two gates before running
 * anything: (1) the input validates against the tool's schema, and (2) the
 * permission manager grants every capability the tool declared. Emits
 * TOOL_STARTED / TOOL_COMPLETED / TOOL_FAILED for the activity panel.
 */
export class ToolRegistry {
  private readonly tools = new Map<string, Tool>();
  private active = 0;
  /** Metacognition (§18): how often each tool actually succeeds when called — a signal for
   *  which tool CHOICES tend to fail, feeding future tool-selection and owner-gated Forge. */
  private readonly stats = new Map<string, { ok: number; fail: number }>();

  private record(name: string, ok: boolean): void {
    const s = this.stats.get(name) ?? { ok: 0, fail: 0 };
    if (ok) s.ok++;
    else s.fail++;
    this.stats.set(name, s);
  }

  /** Per-tool reliability, worst first — tools that fail often (over enough calls) surface. */
  reliability(): { name: string; ok: number; fail: number; failRate: number }[] {
    return [...this.stats.entries()]
      .map(([name, s]) => ({ name, ok: s.ok, fail: s.fail, failRate: s.ok + s.fail ? s.fail / (s.ok + s.fail) : 0 }))
      .sort((a, b) => b.failRate - a.failRate);
  }

  constructor(
    private readonly events: EventBus,
    private readonly permissions: PermissionManager,
  ) {}

  register(tool: Tool): void {
    if (this.tools.has(tool.name)) {
      throw new Error(`Tool "${tool.name}" already registered`);
    }
    this.tools.set(tool.name, tool);
  }

  get(name: string): Tool | undefined {
    return this.tools.get(name);
  }

  list(): Tool[] {
    return [...this.tools.values()];
  }

  /** Tool descriptions for a model's tool-calling API. */
  specs(): ToolSpec[] {
    return this.list().map(toToolSpec);
  }

  count(): number {
    return this.tools.size;
  }

  activeCount(): number {
    return this.active;
  }

  async execute(name: string, input: unknown, ctx: ToolContext = {}): Promise<ToolResult> {
    const tool = this.tools.get(name);
    if (!tool) return { ok: false, error: `Unknown tool: ${name}` };

    const parsed = tool.schema.safeParse(input);
    if (!parsed.success) {
      this.record(name, false); // a mis-shaped call is a failed tool CHOICE — track it
      return { ok: false, error: `Invalid input: ${parsed.error.message}` };
    }

    const permitted = await this.permissions.checkAll(
      tool.permissions,
      `tool:${tool.name}`,
      `Execute tool ${tool.name}`,
    );
    if (!permitted) {
      this.events.emit("TOOL_FAILED", { tool: name, reason: "permission_denied" }, ctx.traceId);
      return { ok: false, error: "Permission denied" }; // gating, not a tool failure → not recorded
    }

    this.events.emit("TOOL_STARTED", { tool: name }, ctx.traceId);
    this.active++;
    try {
      const result = await tool.execute(parsed.data, ctx);
      this.record(name, result.ok);
      this.events.emit("TOOL_COMPLETED", { tool: name, ok: result.ok }, ctx.traceId);
      return result;
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      this.record(name, false);
      this.events.emit("TOOL_FAILED", { tool: name, error }, ctx.traceId);
      return { ok: false, error };
    } finally {
      this.active--;
    }
  }
}
