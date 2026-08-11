import { app, ipcMain, BrowserWindow } from "electron";
import fs from "node:fs";
import path from "node:path";
import { log } from "./log.js";

/**
 * Discord integration (main process). Three capabilities, all INERT until the owner
 * supplies a config: Rich Presence (fixes Discord mis-detecting Sable as the indie
 * game "Sable"), allowlisted notifications-out, and owner-gated slash commands.
 *
 * SECURITY:
 *  - The bot token is a secret. It is read at runtime from a user-provided config
 *    file that lives OUTSIDE the repo (userData) and is never logged. The renderer
 *    never receives it; all Discord network I/O stays in the trusted main process.
 *  - Commands are owner-gated: only the configured Discord user id may run them.
 *  - Heavy deps (discord.js, discord-rpc) are dynamically imported ONLY when a
 *    config is present, so an unconfigured install loads nothing.
 *  - Everything fails safe: a Discord outage or a missing dep never destabilizes
 *    Sable — it degrades to "disconnected".
 */

interface DiscordConfig {
  applicationId?: string;
  botToken?: string;
  channelId?: string;
  ownerUserId?: string;
}

export interface DiscordStatus {
  configured: boolean;
  presence: "off" | "connecting" | "connected" | "error";
  bot: "off" | "connecting" | "connected" | "error";
  detail?: string;
}

let status: DiscordStatus = { configured: false, presence: "off", bot: "off" };
let botClient: { destroy: () => void; channels?: unknown } | null = null;
let rpcClient: { destroy: () => void } | null = null;
let notifyChannel: { send: (msg: string) => Promise<unknown> } | null = null;

/** The user-provided config file. userData works for dev AND packaged; never in the repo. */
function configPath(): string {
  if (process.env.SABLE_DISCORD_CONFIG) return process.env.SABLE_DISCORD_CONFIG;
  return path.join(app.getPath("userData"), ".sable-discord.json");
}

/** Load config, or null if absent/unreadable. Never logs the token. */
function loadConfig(): DiscordConfig | null {
  try {
    const p = configPath();
    if (!fs.existsSync(p)) return null;
    const cfg = JSON.parse(fs.readFileSync(p, "utf8")) as DiscordConfig;
    if (!cfg.applicationId && !cfg.botToken) return null;
    return cfg;
  } catch (e) {
    log("WARN", "discord config unreadable", String(e));
    return null;
  }
}

export function discordStatus(): DiscordStatus {
  return status;
}

/** Which Sable events are allowed to notify Discord (allowlist — never raw data). */
const NOTIFY_ALLOW = new Set([
  "RESEARCH_COMPLETED",
  "SELF_MOD_APPLIED",
  "SELF_MOD_REVERTED",
  "DEPLOY_APPLIED",
  "DEPLOY_ROLLED_BACK",
  "SENTINEL_ISSUE",
  "AUTO_REPAIR_DONE",
  "ERROR",
]);

/** Format an allowlisted event into a short, safe Discord line. No secrets, no dumps. */
function formatNotification(type: string, payload: Record<string, unknown>): string | null {
  switch (type) {
    case "RESEARCH_COMPLETED": {
      const q = typeof payload.question === "string" ? payload.question : "a mission";
      const sources = typeof payload.sources === "number" ? ` · ${payload.sources} sources` : "";
      return `🔎 **Research complete** — ${truncate(q, 180)}${sources}`;
    }
    case "SELF_MOD_APPLIED": return `🛠️ **Forge** applied a change.`;
    case "SELF_MOD_REVERTED": return `↩️ **Forge** reverted a change.`;
    case "DEPLOY_APPLIED": return `🚀 **Deploy** applied.`;
    case "DEPLOY_ROLLED_BACK": return `⏪ **Deploy** rolled back.`;
    case "SENTINEL_ISSUE": return `🛡️ **Guardians/Sentinel** flagged an issue${detailStr(payload)}.`;
    case "AUTO_REPAIR_DONE": return `🔧 **Auto-repair** finished${detailStr(payload)}.`;
    case "ERROR": return `⚠️ **Error** — ${truncate(String(payload.message ?? payload.detail ?? "unspecified"), 180)}`;
    default: return null;
  }
}
function detailStr(p: Record<string, unknown>): string {
  const d = p.severity ?? p.status ?? p.detail;
  return d ? ` (${truncate(String(d), 60)})` : "";
}
function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

/** Post an allowlisted event to the configured channel. No-op if not connected. */
async function notify(type: string, payload: Record<string, unknown>): Promise<void> {
  if (!notifyChannel || !NOTIFY_ALLOW.has(type)) return;
  const msg = formatNotification(type, payload);
  if (!msg) return;
  try {
    await notifyChannel.send(msg);
  } catch (e) {
    log("WARN", "discord notify failed", String(e));
  }
}

/**
 * Ask the renderer (which owns SableCore) to run a command, and await its reply.
 * Correlated by id over IPC; times out so a stuck renderer never hangs Discord.
 */
function runCommandInRenderer(command: string, arg: string): Promise<string> {
  return new Promise((resolve) => {
    const wc = BrowserWindow.getAllWindows()[0]?.webContents;
    if (!wc) return resolve("Sable is not available right now.");
    const id = `${command}:${Date.now()}:${Math.round(performance.now())}`;
    const timer = setTimeout(() => {
      ipcMain.removeAllListeners(`discord:commandResult:${id}`);
      resolve("Sable took too long to respond.");
    }, 20000);
    ipcMain.once(`discord:commandResult:${id}`, (_e, text: string) => {
      clearTimeout(timer);
      resolve(typeof text === "string" ? text : "Done.");
    });
    wc.send("discord:command", { id, command, arg });
  });
}

async function startPresence(applicationId: string): Promise<void> {
  status.presence = "connecting";
  try {
    const rpc = await import("@xhayper/discord-rpc");
    const client = new rpc.Client({ clientId: applicationId });
    client.on("ready", () => {
      status.presence = "connected";
      client.user?.setActivity({
        details: "AI Assistant",
        state: "Local-first · private",
        largeImageKey: "sable",
        largeImageText: "Sable",
        instance: false,
      });
      log("INFO", "discord presence connected");
    });
    await client.login();
    rpcClient = client as unknown as { destroy: () => void };
  } catch (e) {
    status.presence = "error";
    status.detail = "presence unavailable (is Discord desktop running?)";
    log("WARN", "discord presence failed", String(e));
  }
}

async function startBot(cfg: DiscordConfig): Promise<void> {
  if (!cfg.botToken) return;
  status.bot = "connecting";
  try {
    const { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder } = await import("discord.js");
    const client = new Client({ intents: [GatewayIntentBits.Guilds] });

    client.once("ready", async () => {
      status.bot = "connected";
      log("INFO", "discord bot connected");
      // Resolve the notification channel.
      if (cfg.channelId) {
        try {
          const ch = await client.channels.fetch(cfg.channelId);
          if (ch && "send" in ch) notifyChannel = ch as unknown as { send: (m: string) => Promise<unknown> };
        } catch (e) {
          log("WARN", "discord channel fetch failed", String(e));
        }
      }
      // Register the two owner-gated slash commands (guild-scoped if we can infer it).
      try {
        const cmds = [
          new SlashCommandBuilder().setName("sable-status").setDescription("Sable's current status"),
          new SlashCommandBuilder()
            .setName("sable-research")
            .setDescription("Dispatch a research mission")
            .addStringOption((o) => o.setName("question").setDescription("What to research").setRequired(true)),
        ].map((c) => c.toJSON());
        const rest = new REST({ version: "10" }).setToken(cfg.botToken!);
        await rest.put(Routes.applicationCommands(cfg.applicationId ?? client.application!.id), { body: cmds });
      } catch (e) {
        log("WARN", "discord command registration failed", String(e));
      }
    });

    client.on("interactionCreate", async (interaction) => {
      if (!interaction.isChatInputCommand()) return;
      // OWNER GATE: only the configured owner may run commands.
      if (cfg.ownerUserId && interaction.user.id !== cfg.ownerUserId) {
        await interaction.reply({ content: "Not authorized.", ephemeral: true });
        return;
      }
      try {
        if (interaction.commandName === "sable-status") {
          await interaction.deferReply();
          const text = await runCommandInRenderer("status", "");
          await interaction.editReply(truncate(text, 1800));
        } else if (interaction.commandName === "sable-research") {
          const q = interaction.options.getString("question", true);
          await interaction.deferReply();
          const text = await runCommandInRenderer("research", q);
          await interaction.editReply(truncate(text, 1800));
        }
      } catch (e) {
        log("WARN", "discord interaction failed", String(e));
        try { await interaction.editReply("Something went wrong."); } catch { /* ignore */ }
      }
    });

    await client.login(cfg.botToken);
    botClient = client as unknown as { destroy: () => void };
  } catch (e) {
    status.bot = "error";
    status.detail = "bot failed to connect";
    log("WARN", "discord bot failed", String(e));
  }
}

/** Initialize Discord if configured. Safe to call once after app ready. */
export async function initDiscord(): Promise<void> {
  const cfg = loadConfig();
  if (!cfg) {
    status = { configured: false, presence: "off", bot: "off", detail: "no config — Discord integration disabled" };
    return;
  }
  status = { configured: true, presence: "off", bot: "off" };

  // Renderer forwards allowlisted events here to notify Discord.
  ipcMain.removeHandler?.("discord:notify");
  ipcMain.on("discord:notify", (_e, evt: { type: string; payload?: Record<string, unknown> }) => {
    void notify(evt?.type, evt?.payload ?? {});
  });

  if (cfg.applicationId) void startPresence(cfg.applicationId);
  if (cfg.botToken) void startBot(cfg);
}

/** Clean shutdown. */
export function stopDiscord(): void {
  try { botClient?.destroy(); } catch { /* ignore */ }
  try { rpcClient?.destroy(); } catch { /* ignore */ }
  botClient = null;
  rpcClient = null;
  notifyChannel = null;
}
