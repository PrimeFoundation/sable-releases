# Sable — Discord Integration Plan

**Scope (approved):** runs **inside the Sable desktop app** (online while Sable is
open). Three capabilities:
1. **Rich Presence** — replace Discord's "Playing Sable" (a false match to the indie
   game *Sable*) with Sable's own activity, e.g. "Sable · AI Assistant".
2. **Notifications out** — Sable posts events to a channel (research done, Forge
   build result, Guardians alert, etc.). One-way.
3. **Commands/control** — owner-gated slash commands (status, dispatch research).

**Not in scope:** full conversational chat from Discord.

**Status:** PLAN. No integration code or dependencies added yet.

---

## Two distinct Discord mechanisms

| Capability | Mechanism | Needs | Secret? |
|---|---|---|---|
| Rich Presence | local Discord client IPC (discord-rpc) | **Application ID** + Discord running on the machine | No (App ID is public-ish) |
| Notifications + commands | Gateway bot (discord.js) | **Bot token** + channel/guild ID | **YES — bot token is a secret** |

Both belong to ONE Discord Application you create once.

## What YOU need to do (I can't — account/credential actions)

1. **Create a Discord Application** — <https://discord.com/developers/applications> →
   *New Application* → name it "Sable".
2. Copy the **Application ID** (General Information).
3. **Add a Bot** (Bot tab) → **Reset Token** → copy the **bot token**. Enable the
   *Message Content* intent only if you later want chat (not needed for scope above).
4. **Invite the bot** to your server: OAuth2 → URL Generator → scopes `bot` +
   `applications.commands`, minimal permissions (Send Messages). Open the URL, add
   it to your server. Note the **channel ID** you want notifications in (enable
   Developer Mode → right-click channel → Copy ID).

## How the secret is handled (security)

- The bot token goes in a **gitignored** local config — never in the repo, package,
  logs, or the exe. Proposed: `apps/desktop/.sable-discord.json` (gitignored), or
  env vars `DISCORD_BOT_TOKEN` / `DISCORD_APP_ID` / `DISCORD_CHANNEL_ID`.
- You place the token there yourself; **I never handle or enter it.**
- Integration is **inert until configured** — no token → the whole subsystem is off
  (same pattern as the updater). No accidental connection.
- Eventually the token can move into the owner-encrypted store (like the identity
  keystore) so it's protected at rest; for now a gitignored config is the safe start.

## Architecture (in-app, inert by default)

```
electron/discord.ts  (main process)
  ├─ config()            reads env/gitignored config; absent → disabled
  ├─ presence            discord-rpc → sets activity (fixes "Playing Sable")
  ├─ notifier            discord.js → posts events to the configured channel
  │                      subscribes to Sable events (RESEARCH_COMPLETED,
  │                      DEPLOY_*, SENTINEL_ISSUE, future guardians:state)
  └─ commands            slash commands (/sable status, /sable research <q>),
                         OWNER-GATED — only the configured owner user ID may run
                         privileged commands; validated + audited
IPC: sable:discordStatus (read-only), sable:discordConnect/Disconnect (owner)
Settings → a small Discord panel: connection status, channel, on/off.
```

**Guardrails:**
- Owner-gating on control commands (map a Discord user ID → owner; others get
  read-only or nothing). Ties into Guardians capability model later.
- Notifications are **allowlisted event types** — never dump raw internal data or
  secrets to Discord.
- Rate-limited; fails safe (a Discord outage never destabilizes Sable — it's an
  optional, observability-style component).
- Reconnect with backoff; disabled cleanly on app quit.

## Dependencies (to add when implementing)

- `discord.js` (gateway bot: notifications + slash commands)
- a Rich Presence client (`@xhayper/discord-rpc`, a maintained fork of discord-rpc)

Both are standard, not Claude-specific.

## Phased plan

| Stage | Deliverable |
|---|---|
| **1** | Rich Presence — fixes "Playing Sable" immediately once App ID is set |
| **2** | Notifier — post an allowlisted event (e.g. research complete) to a channel |
| **3** | Slash commands — `/sable status` (read-only) then owner-gated `/sable research` |
| **4** | Settings panel + owner-encrypted token storage + audit |

**Immediate no-code workaround for "Playing Sable" right now:** Discord →
Settings → *Registered Games* (or *Activity Privacy*) → remove the "Sable" entry, or
turn off "Display current activity as a status message."

---

*Next: once the Discord Application exists and the App ID (+ token for Stages 2–3)
are placed in the gitignored config, I implement Stage 1 first (Rich Presence) and
verify the "Playing Sable" label is replaced.*
