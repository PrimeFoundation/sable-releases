import { z } from "zod";
import { Permission } from "@sable/shared";
import type { Tool, ToolResult } from "../tools/Tool.js";
import type { SelfModifyProvider } from "./SelfModifier.js";

/**
 * The tool through which Sable proposes a change to its OWN source. It declares
 * SELF_MODIFY, so the capability is gated up front; the deeper enforcement (the
 * Constitution/tier policy, the owner-approval gate for protected changes, the
 * master switch, isolation + validation + rollback) all live behind the provider
 * in the main process. The model supplies COMPLETE file contents for each edit.
 *
 * The tool call "succeeds" when the lifecycle ran; the returned data.status says
 * what actually happened (applied | reverted | rejected | blocked).
 */
const editSchema = z.union([
  z.object({ path: z.string(), kind: z.enum(["modify", "create"]), content: z.string() }),
  z.object({ path: z.string(), kind: z.literal("delete") }),
]);

export class SelfModifyTool implements Tool<{
  summary: string;
  edits: z.infer<typeof editSchema>[];
  touches?: ("permissions" | "identity" | "privacy" | "network" | "secrets" | "deploy")[];
}> {
  name = "self_modify";
  description =
    "Propose a change to Sable's OWN source code. Provide a short summary and the complete new content for " +
    "each edited/created file (or mark a file for deletion). Open-tier changes are applied autonomously on an " +
    "isolated branch after passing validation; changes touching the Constitution (permissions, identity, " +
    "privacy, egress) require the owner's approval. Nothing is kept unless tests + typecheck pass.";
  permissions = [Permission.SELF_MODIFY];
  schema = z.object({
    summary: z.string(),
    edits: z.array(editSchema).min(1),
    touches: z.array(z.enum(["permissions", "identity", "privacy", "network", "secrets", "deploy"])).optional(),
  });
  constructor(private readonly provider: SelfModifyProvider) {}
  async execute(input: {
    summary: string;
    edits: z.infer<typeof editSchema>[];
    touches?: ("permissions" | "identity" | "privacy" | "network" | "secrets" | "deploy")[];
  }): Promise<ToolResult> {
    try {
      const res = await this.provider.apply(input);
      return { ok: res.status === "applied", data: res, error: res.status === "applied" ? undefined : res.detail };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
}
