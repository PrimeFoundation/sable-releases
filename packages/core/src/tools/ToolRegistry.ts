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
      return { ok: false, error: `Invalid input: ${parsed.error.message}` };
    }

    const permitted = await this.permissions.checkAll(
      tool.permissions,
      `tool:${tool.name}`,
      `Execute tool ${tool.name}`,
    );
    if (!permitted) {
      this.events.emit("TOOL_FAILED", { tool: name, reason: "permission_denied" }, ctx.traceId);
      return { ok: false, error: "Permission denied" };
    }

    this.events.emit("TOOL_STARTED", { tool: name }, ctx.traceId);
    this.active++;
    try {
      const result = await tool.execute(parsed.data, ctx);
      this.events.emit("TOOL_COMPLETED", { tool: name, ok: result.ok }, ctx.traceId);
      return result;
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      this.events.emit("TOOL_FAILED", { tool: name, error }, ctx.traceId);
      return { ok: false, error };
    } finally {
      this.active--;
    }
  }
}
