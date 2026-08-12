import { app, BrowserWindow, ipcMain, session, desktopCapturer, screen, shell } from "electron";
import { fileURLToPath } from "node:url";
import path from "node:path";
import os from "node:os";
import { fetchUrl, webSearch } from "./net.js";
import * as forge from "./forge.js";
import * as selfmod from "./selfmod.js";
import { storeGet, storeSet, storeDelete, storeKeys, storePath } from "./store.js";
import { ttsStatus, synthesize, preloadVoice, voiceTest, getVoiceConfig, setVoiceConfig } from "./tts.js";
import { extractPdf } from "./pdf.js";
import { log, logFilePath, lastLoggedError, closeLog } from "./log.js";
import { updateStatus, checkForUpdates } from "./update.js";
import { initDiscord, stopDiscord, discordStatus } from "./discord.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// --- Application identity (Stage 5/6) ---
// Windows identity (taskbar grouping, Start-Menu/jump-list, notification source)
// comes from the AppUserModelId + the packaged exe's metadata — NOT app.setName.
// We deliberately do NOT call app.setName('Sable'): that would repoint userData
// and orphan the owner's identity + Knowledge Vault. Instead we PIN userData to a
// single stable location so it can never drift between dev, packaged, or renames
// (data safety, Stage 31 — user data outlives everything).
try {
  app.setPath("userData", path.join(app.getPath("appData"), "@sable", "desktop"));
} catch (e) {
  console.error("[sable] could not pin userData path", e);
}
if (process.platform === "win32") app.setAppUserModelId("ai.sable.desktop");

// --- App/data separation guarantee (update architecture) ---
// The cardinal rule of updatable software: application files (which an update
// REPLACES wholesale) and user data (which must SURVIVE every update) live in
// completely separate trees. The installer writes program files under the install
// dir; all user data — identity, Vault, memory, backups, config, logs — lives in
// userData (pinned above to %APPDATA%/@sable/desktop). This computes and verifies
// that separation so a botched update can never land data inside the install dir
// where the next update would wipe it.
function dataIsolation(): {
  isolated: boolean;
  userData: string;
  installDir: string;
  reason?: string;
} {
  const userData = path.resolve(app.getPath("userData"));
  // The install/app tree an update replaces: packaged → the dir holding the exe
  // (and asar under resources); dev → the app source root. Any of these being an
  // ancestor of userData would be unsafe.
  const installDir = app.isPackaged ? path.dirname(app.getPath("exe")) : path.resolve(app.getAppPath());
  const roots = [installDir];
  if (app.isPackaged) roots.push(path.resolve(process.resourcesPath));
  const ud = userData.toLowerCase();
  const nested = roots.find((r) => {
    const base = r.toLowerCase().replace(/[\\/]+$/, "") + path.sep;
    return ud === r.toLowerCase() || ud.startsWith(base);
  });
  return nested
    ? { isolated: false, userData, installDir, reason: `user data lives inside the install tree (${nested})` }
    : { isolated: true, userData, installDir };
}

// Single-instance: clicking Sable again focuses the existing window instead of
// spawning a duplicate app + duplicate services (Stage 17).
if (!app.requestSingleInstanceLock()) {
  app.quit();
}

// --- Global crash handling (Stage 13) — log, never take the app down silently. ---
process.on("uncaughtException", (err) => log("ERROR", "uncaughtException", err?.stack ?? String(err)));
process.on("unhandledRejection", (reason) => log("ERROR", "unhandledRejection", reason instanceof Error ? reason.stack : String(reason)));

// Vite injects these in dev; undefined in a packaged build.
const DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL;
const RENDERER_DIST = path.join(__dirname, "../dist");

// Smoke mode: launch, confirm the window loads, then exit. Used for CI/headless
// verification where no display is attached.
const SMOKE = process.argv.includes("--smoke") || process.env.SABLE_SMOKE === "1";

let mainWindow: BrowserWindow | null = null;
let rendererReloads = 0;
const MAX_RENDERER_RELOADS = 3;
const startedAt = Date.now();

// Recovery mode (Stage 30): count start attempts; the renderer resets this once it
// reaches a healthy READY state. If we've failed to get there repeatedly, boot in
// SAFE MODE — the shell still runs, but the core skips its risky background
// subsystems so a bad persisted state can't keep crashing us on launch.
const SAFE_MODE_THRESHOLD = 3;
const priorFailures = (typeof storeGet("app:startFailures") === "number" ? (storeGet("app:startFailures") as number) : 0);
const SAFE_MODE = !SMOKE && priorFailures >= SAFE_MODE_THRESHOLD;
// Smoke launches aren't real sessions — don't count them toward the crash-loop
// threshold (they intentionally quit before reaching a healthy state).
if (!SMOKE) {
  try {
    storeSet("app:startFailures", priorFailures + 1);
  } catch {
    /* store unavailable — proceed normally */
  }
}

/**
 * Choose which monitor Sable opens on. Preference order:
 *   1. a display whose label matches SABLE_DISPLAY (e.g. "philips"),
 *   2. any Philips-labeled display,
 *   3. the last non-primary (external) display,
 *   4. null → let the OS place it (single-monitor).
 * Lets the owner keep Sable off the primary screen (e.g. while gaming).
 */
function pickTargetDisplay(): Electron.Display | null {
  const displays = screen.getAllDisplays();
  const want = (process.env.SABLE_DISPLAY || "").toLowerCase().trim();
  const labeled = (needle: string) => displays.find((d) => (d.label || "").toLowerCase().includes(needle));
  if (want && labeled(want)) return labeled(want)!;
  // Philips monitors report their label as "PHL <model>" (EDID vendor code), not
  // "Philips" — so match both.
  const philips = labeled("philips") || labeled("phl");
  if (philips) return philips;
  const primaryId = screen.getPrimaryDisplay().id;
  const externals = displays.filter((d) => d.id !== primaryId);
  return externals[externals.length - 1] ?? null;
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 980,
    minHeight: 640,
    show: false,
    backgroundColor: "#050505",
    title: "Sable",
    titleBarStyle: "hidden",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      // Let Sable speak without a direct click each time (TTS fires after the
      // model responds, outside the user-gesture window).
      autoplayPolicy: "no-user-gesture-required",
      // Keep renderer timers running at full speed when Sable is unfocused /
      // backgrounded. Chromium otherwise throttles background timers, which
      // would stall Aeon's autonomous research loop the moment you switch away
      // (e.g. to a game on another monitor) — the opposite of what we want.
      backgroundThrottling: false,
    },
  });

  // Place the window on the chosen monitor (default: Philips / external) so it
  // doesn't pop up over whatever's on the primary screen.
  try {
    const disp = pickTargetDisplay();
    console.log("[sable] displays:", screen.getAllDisplays().map((d) => `${d.id}:${d.label}`).join(", "));
    if (disp) {
      const wa = disp.workArea;
      const [w, h] = mainWindow.getSize();
      mainWindow.setPosition(Math.round(wa.x + (wa.width - w) / 2), Math.round(wa.y + (wa.height - h) / 2));
      console.log(`[sable] placed window on display ${disp.id} (${disp.label})`);
    }
  } catch (e) {
    console.error("[sable] display placement failed", e);
  }

  mainWindow.once("ready-to-show", () => {
    // SABLE_NOFOCUS shows the window WITHOUT stealing focus — used when relaunching
    // while the owner is doing something fullscreen (e.g. a game) on another screen.
    if (process.env.SABLE_NOFOCUS === "1") mainWindow?.showInactive();
    else mainWindow?.show();
    if (SMOKE) {
      console.log("[sable] smoke: window ready-to-show OK");
      setTimeout(() => app.quit(), 500);
    }
  });

  // Security (Stage 20): the renderer is Sable's UI, not a browser. Never let it
  // navigate away from the app, and route any external link (e.g. a research
  // source) to the OS browser instead of opening an in-app window.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (e, url) => {
    const allowed =
      url.startsWith("file://") ||
      url.startsWith("http://localhost:") ||
      url.startsWith("http://127.0.0.1:") ||
      (DEV_SERVER_URL !== undefined && url.startsWith(DEV_SERVER_URL));
    if (!allowed) {
      e.preventDefault();
      log("WARN", "blocked navigation", url);
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    }
  });

  mainWindow.webContents.on("did-finish-load", () => {
    log("INFO", "renderer finished loading");
    rendererReloads = 0; // a clean load resets the recovery counter
    // The renderer loaded — this launch is not a boot crash-loop. Clear the
    // start-failure counter now (markHealthy refines this once init completes).
    try {
      storeSet("app:startFailures", 0);
    } catch {
      /* ignore */
    }
  });
  mainWindow.webContents.on("did-fail-load", (_e, code, desc) => {
    log("ERROR", "renderer failed to load", { code, desc });
    if (SMOKE) app.exit(1);
  });
  // Renderer crash recovery (Stage 14): reload a limited number of times with
  // backoff; if it keeps dying, stop rather than loop forever.
  mainWindow.webContents.on("render-process-gone", (_e, details) => {
    log("ERROR", "render-process-gone", details);
    if (SMOKE) return app.exit(1);
    if (rendererReloads < MAX_RENDERER_RELOADS) {
      rendererReloads++;
      const delay = 500 * rendererReloads;
      log("WARN", `attempting renderer recovery ${rendererReloads}/${MAX_RENDERER_RELOADS}`, { delay });
      setTimeout(() => {
        try {
          mainWindow?.webContents.reload();
        } catch (e) {
          log("ERROR", "renderer recovery reload failed", String(e));
        }
      }, delay);
    } else {
      log("FATAL", "renderer crashed repeatedly — giving up recovery");
    }
  });

  // The renderer reads ?safe=1 to boot the core in safe mode.
  const query = SAFE_MODE ? { safe: "1" } : undefined;
  if (SAFE_MODE) log("WARN", "starting in SAFE MODE after repeated failed launches", { priorFailures });
  if (DEV_SERVER_URL) {
    log("INFO", "loading dev server", DEV_SERVER_URL);
    void mainWindow.loadURL(DEV_SERVER_URL + (SAFE_MODE ? "?safe=1" : ""));
  } else {
    log("INFO", "loading built renderer");
    void mainWindow.loadFile(path.join(RENDERER_DIST, "index.html"), { query });
  }
}

// Native telemetry the renderer can't get on its own. This is the only
// privileged surface exposed to the UI in v0.1.
ipcMain.handle("sable:appInfo", () => ({
  appVersion: app.getVersion(),
  electron: process.versions.electron,
  chrome: process.versions.chrome,
  node: process.versions.node,
  platform: `${os.type()} ${os.release()}`,
  arch: process.arch,
}));

// Diagnostics (Stage 29): a safe, secret-free snapshot of the shell's health for
// the About/Diagnostics screen and bug reports.
ipcMain.handle("sable:diagnostics", () => ({
  app: "Sable",
  version: app.getVersion(),
  packaged: app.isPackaged,
  mode: DEV_SERVER_URL ? "development" : "production",
  electron: process.versions.electron,
  chrome: process.versions.chrome,
  node: process.versions.node,
  platform: `${os.type()} ${os.release()}`,
  arch: process.arch,
  userData: app.getPath("userData"),
  logFile: logFilePath(),
  storeFile: storePath(),
  voice: ttsStatus(),
  lastError: lastLoggedError(),
  safeMode: SAFE_MODE,
  startedAt: startedAt,
  uptimeMs: Date.now() - startedAt,
  dataIsolation: dataIsolation(),
  update: updateStatus(),
}));

// --- Update surface (foundation; inert by default) ---
// Read-only status for the About/Diagnostics screen — always safe to call.
ipcMain.handle("sable:updateStatus", () => updateStatus());
// Manual, owner-gated update CHECK. Read-only: reports availability, never
// downloads or applies. Owner authentication is enforced in the renderer/core
// before this is invoked; the feature switch + signature check gate it further.
ipcMain.handle("sable:checkForUpdates", async () => {
  log("INFO", "manual update check requested");
  return await checkForUpdates();
});
// Discord integration status (read-only; never exposes the token).
ipcMain.handle("sable:discordStatus", () => discordStatus());

// The renderer calls this once it reaches a healthy READY state, clearing the
// start-failure counter so the NEXT launch is a normal (not safe-mode) start.
ipcMain.handle("sable:markHealthy", () => {
  try {
    storeSet("app:startFailures", 0);
  } catch {
    /* ignore */
  }
  return true;
});

// Persistent, origin-independent key/value store (owner identity + all durable
// state). Lives in a file the main process owns, so it survives dev port drift
// and the dev→packaged origin change. This is what makes ownership "built in."
ipcMain.handle("store:get", (_e, key: string) => storeGet(key));
ipcMain.handle("store:set", (_e, key: string, value: unknown) => storeSet(key, value));
ipcMain.handle("store:delete", (_e, key: string) => storeDelete(key));
ipcMain.handle("store:keys", (_e, prefix?: string) => storeKeys(prefix));
ipcMain.handle("store:path", () => storePath());

// Privileged network access (main process only; renderer stays sandboxed).
// The tool layer gates each of these behind the EXTERNAL_ACTION permission.
ipcMain.handle("sable:fetchUrl", (_e, url: string) => fetchUrl(url));
ipcMain.handle("sable:webSearch", (_e, query: string) => webSearch(query));

// Forge (self-engineering, Phase 1: read-only codebase intelligence). Runs in
// main with filesystem access confined to the repo; the tool layer gates each
// call behind SELF_INSPECT.
ipcMain.handle("forge:projectMap", () => forge.projectMap());
ipcMain.handle("forge:search", (_e, query: string, opts?: { glob?: string; limit?: number }) => forge.search(query, opts));
ipcMain.handle("forge:read", (_e, p: string, opts?: { start?: number; end?: number }) => forge.readSource(p, opts));
ipcMain.handle("forge:listFiles", (_e, glob?: string) => forge.listFiles(glob));
// Phase 2: read-only git inspection + whitelisted, non-destructive validation.
ipcMain.handle("forge:gitInfo", (_e, opts?: { limit?: number }) => forge.gitInfo(opts));
ipcMain.handle("forge:diff", (_e, p?: string) => forge.diff(p));
ipcMain.handle("forge:runCheck", (_e, check: string) => forge.runCheck(check));

// Self-modification (Phase 3 activation). The renderer submits only a proposal;
// classification, the owner-approval gate, isolation, validation, and rollback
// all run here in main. Guarded by a master switch (default OFF).
ipcMain.handle("forge:selfmod:apply", (_e, req: selfmod.ProposalRequest) => selfmod.applyProposal(req));
ipcMain.handle("forge:selfmod:classify", (_e, edits: Parameters<typeof selfmod.classify>[0], touches?: Parameters<typeof selfmod.classify>[1]) => selfmod.classify(edits, touches));
ipcMain.handle("forge:selfmod:isEnabled", () => selfmod.isEnabled());
ipcMain.handle("forge:selfmod:setEnabled", (_e, v: boolean) => selfmod.setEnabled(v));
ipcMain.handle("forge:selfmod:approvalResponse", (_e, id: number, approved: boolean) => selfmod.resolveApproval(id, approved));
ipcMain.handle("forge:selfmod:deploy", (_e, branch: string) => selfmod.deployBranch(branch));

// Local neural voice (Piper). Synthesis runs here in main (the renderer is
// sandboxed); nothing spoken ever leaves the machine. Reports unavailable until
// a piper binary + voice model are present, so the UI can fall back gracefully.
ipcMain.handle("tts:status", () => ttsStatus());
ipcMain.handle("tts:synthesize", (_e, text: string, opts?: Parameters<typeof synthesize>[1]) => synthesize(text, opts));
ipcMain.handle("tts:voiceTest", (_e, line: string) => voiceTest(line));
ipcMain.handle("tts:voiceConfig", () => getVoiceConfig());
ipcMain.handle("tts:setVoiceConfig", (_e, patch: Parameters<typeof setVoiceConfig>[0]) => setVoiceConfig(patch));

// PDF text extraction (main-process, local). The renderer sends bytes; we return
// plain text it can ingest into the knowledge base.
ipcMain.handle("pdf:extract", (_e, base64: string) => extractPdf(base64));

// Vision: capture the primary screen as raw base64 PNG for a multimodal model.
// Local only — the image goes to the on-device model, never off the machine.
ipcMain.handle("vision:captureScreen", async () => {
  try {
    const { width, height } = screen.getPrimaryDisplay().size;
    const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width, height } });
    const primary = sources[0];
    if (!primary) return null;
    return primary.thumbnail.toPNG().toString("base64");
  } catch (e) {
    console.error("[sable] screen capture failed", e);
    return null;
  }
});

// Custom titlebar window controls. Resolve the window from the event sender
// (robust against a stale module-level reference), falling back to mainWindow.
function senderWindow(e: Electron.IpcMainEvent): BrowserWindow | null {
  return BrowserWindow.fromWebContents(e.sender) ?? mainWindow;
}
ipcMain.on("win:minimize", (e) => {
  console.log("[sable] win:minimize");
  senderWindow(e)?.minimize();
});
ipcMain.on("win:maximize", (e) => {
  console.log("[sable] win:maximize");
  const win = senderWindow(e);
  if (!win) return;
  if (win.isMaximized()) win.unmaximize();
  else win.maximize();
});
ipcMain.on("win:close", (e) => {
  console.log("[sable] win:close");
  senderWindow(e)?.close();
});

// A second launch (clicking Sable again) focuses the running window.
app.on("second-instance", () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  log("INFO", "app ready", { version: app.getVersion(), packaged: app.isPackaged, mode: DEV_SERVER_URL ? "dev" : "prod" });
  // Verify the app/data separation invariant every launch. This should always be
  // isolated (userData is pinned outside the install tree); if it ever isn't, that
  // is a serious data-safety defect an update could turn into data loss — log loud.
  const iso = dataIsolation();
  if (iso.isolated) log("INFO", "data isolation OK", { userData: iso.userData, installDir: iso.installDir });
  else log("ERROR", "DATA ISOLATION VIOLATED", { reason: iso.reason, userData: iso.userData, installDir: iso.installDir });
  // Least privilege: only grant the permissions Sable actually needs (mic for
  // voice); deny everything else the renderer might request.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => {
    const p = permission as string;
    cb(p === "media" || p === "microphone" || p === "audioCapture");
  });
  createWindow();
  // Preload the neural voice engines (Supertonic + Kokoro) once, off the critical
  // path — they stay resident so no reload happens per request. Startup health is
  // logged inside preloadVoice(); failures degrade to the browser voice, never Piper.
  void preloadVoice();
  // Discord integration — inert unless the owner has dropped a config in userData.
  // Never blocks startup; failures degrade to "disconnected".
  void initDiscord();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

// Clean shutdown (Stage 18): flush the log on the way out.
app.on("before-quit", () => {
  log("INFO", "app quitting");
  stopDiscord();
  closeLog();
});
