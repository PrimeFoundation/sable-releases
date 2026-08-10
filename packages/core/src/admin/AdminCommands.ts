import type { MemoryCategory } from "../memory/MemorySystem.js";
import { MEMORY_CATEGORIES } from "../memory/MemorySystem.js";

/**
 * Owner commands make privileged changes (like forgetting memory) that Sable
 * never does on its own. They require an authenticated OWNER session — the
 * owner unlocks with their credential in System → Identity (never typed into
 * chat, never logged), then these commands work for the session's duration.
 *
 * Syntax:  /admin <action> [args]
 *   /admin list                    list learned memory
 *   /admin forget <text>           remove one memory
 *   /admin remember [category] <text>   add a memory
 *   /admin wipe memory             erase all learned memory
 *   /admin lock                    end the owner session
 *   /admin help
 */
export const ADMIN_PREFIX = "/admin";

export type AdminAction =
  | "forget"
  | "remember"
  | "wipe"
  | "list"
  | "lock"
  | "selfmod"
  | "deploy"
  | "help"
  | "unknown";

export interface AdminCommand {
  isAdmin: boolean;
  action: AdminAction;
  args: string;
  category?: MemoryCategory;
}

export function parseAdminCommand(text: string): AdminCommand {
  const trimmed = text.trim();
  if (!trimmed.toLowerCase().startsWith(ADMIN_PREFIX)) {
    return { isAdmin: false, action: "unknown", args: "" };
  }
  const rest = trimmed.slice(ADMIN_PREFIX.length).trim();
  const parts = rest.split(/\s+/);
  const actionWord = (parts[0] ?? "").toLowerCase();
  let action: AdminAction = "unknown";
  if (actionWord === "forget") action = "forget";
  else if (actionWord === "remember") action = "remember";
  else if (actionWord === "wipe" || actionWord === "clear") action = "wipe";
  else if (actionWord === "list" || actionWord === "memories") action = "list";
  else if (actionWord === "lock") action = "lock";
  else if (actionWord === "selfmod" || actionWord === "self-modify") action = "selfmod";
  else if (actionWord === "deploy") action = "deploy";
  else if (actionWord === "help" || actionWord === "") action = "help";

  let args = rest.slice(actionWord.length).trim();
  let category: MemoryCategory | undefined;
  if (action === "remember") {
    const first = args.split(/\s+/)[0]?.toLowerCase();
    if (first && (MEMORY_CATEGORIES as string[]).includes(first)) {
      category = first as MemoryCategory;
      args = args.slice(first.length).trim();
    }
  }
  return { isAdmin: true, action, args, category };
}
