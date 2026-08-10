import type { MemoryCategory } from "../memory/MemorySystem.js";
import { MEMORY_CATEGORIES } from "../memory/MemorySystem.js";

/**
 * Admin commands let the owner make privileged changes (like forgetting memory)
 * that Sable will never do on its own. They are gated by a secret key only the
 * owner knows, and are parsed/handled inside core — they never reach the model.
 *
 * Syntax:  /admin <key> <action> [args]
 *   /admin <key> forget <text>            remove one memory
 *   /admin <key> remember [category] <text>   add a memory
 *   /admin <key> wipe memory              erase all learned memory
 *   /admin <key> list                     list learned memory
 *   /admin <key> help
 */
export const ADMIN_PREFIX = "/admin";

export type AdminAction = "forget" | "remember" | "wipe" | "list" | "help" | "unknown";

export interface AdminCommand {
  isAdmin: boolean;
  keyOk: boolean;
  action: AdminAction;
  args: string;
  category?: MemoryCategory;
}

export function parseAdminCommand(text: string, adminKey: string): AdminCommand {
  const trimmed = text.trim();
  if (!trimmed.toLowerCase().startsWith(ADMIN_PREFIX)) {
    return { isAdmin: false, keyOk: false, action: "unknown", args: "" };
  }
  const rest = trimmed.slice(ADMIN_PREFIX.length).trim();
  const [providedKey, ...tail] = rest.split(/\s+/);
  const keyOk = providedKey !== undefined && providedKey === adminKey;
  const afterKey = rest.slice((providedKey ?? "").length).trim();
  const actionWord = (tail[0] ?? "").toLowerCase();
  let action: AdminAction = "unknown";
  if (actionWord === "forget") action = "forget";
  else if (actionWord === "remember") action = "remember";
  else if (actionWord === "wipe" || actionWord === "clear") action = "wipe";
  else if (actionWord === "list" || actionWord === "memories") action = "list";
  else if (actionWord === "help" || actionWord === "") action = "help";

  let args = afterKey.slice(actionWord.length).trim();
  let category: MemoryCategory | undefined;
  if (action === "remember") {
    // Optional leading [category].
    const first = args.split(/\s+/)[0]?.toLowerCase();
    if (first && (MEMORY_CATEGORIES as string[]).includes(first)) {
      category = first as MemoryCategory;
      args = args.slice(first.length).trim();
    }
  }
  return { isAdmin: true, keyOk, action, args, category };
}

/** Redact the admin key before a command is persisted to conversation history. */
export function redactAdminKey(text: string, adminKey: string): string {
  if (!adminKey) return text;
  return text.split(adminKey).join("••••");
}
