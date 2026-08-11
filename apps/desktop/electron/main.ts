import { app, BrowserWindow, ipcMain, session, desktopCapturer, screen } from "electron";
import { fileURLToPath } from "node:url";
import path from "node:path";
import os from "node:os";
import { fetchUrl, webSearch } from "./net.js";
import * as forge from "./forge.js";
import * as selfmod from "./selfmod.js";
import { storeGet, storeSet, storeDelete, storeKeys, storePath } from "./store.js";
import { ttsStatus, synthesize } from "./tts.js";
import { extractPdf } from "./pdf.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Vite injects these in dev; undefined in a packaged build.
const DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL;
const RENDERER_DIST = path.join(__dirname, "../dist");

// Smoke mode: launch, confirm the window loads, then exit. Used for CI/headless
// verification where no display is attached.
const SMOKE = process.argv.includes("--smoke") || process.env.SABLE_SMOKE === "1";

let mainWindow: BrowserWindow | null = null;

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

  mainWindow.webContents.on("did-finish-load", () => {
    console.log("[sable] renderer finished loading");
  });
  mainWindow.webContents.on("did-fail-load", (_e, code, desc) => {
    console.error("[sable] renderer failed to load", code, desc);
    if (SMOKE) app.exit(1);
  });

  if (DEV_SERVER_URL) {
    console.log("[sable] loading DEV SERVER:", DEV_SERVER_URL);
    void mainWindow.loadURL(DEV_SERVER_URL);
  } else {
    console.log("[sable] loading BUILT renderer:", path.join(RENDERER_DIST, "index.html"));
    void mainWindow.loadFile(path.join(RENDERER_DIST, "index.html"));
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
ipcMain.handle("tts:synthesize", (_e, text: string, opts?: { rate?: number }) => synthesize(text, opts));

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

app.whenReady().then(() => {
  // Allow microphone/media locally so voice input can capture audio. Everything
  // is on-device; no audio leaves the machine.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => {
    const p = permission as string;
    cb(p === "media" || p === "microphone" || p === "audioCapture");
  });
  createWindow();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
