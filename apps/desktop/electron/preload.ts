import { contextBridge, ipcRenderer } from "electron";

export interface FetchResult {
  ok: boolean;
  status?: number;
  url?: string;
  title?: string;
  text?: string;
  error?: string;
}
export interface SearchResult {
  ok: boolean;
  results: { title: string; url: string }[];
  error?: string;
}

/**
 * The privileged bridge. A tiny, explicit surface crosses into the renderer:
 * native app info and gated network access. The renderer holds no ambient
 * network power of its own — every web call routes through here, and the tool
 * layer requires owner approval (EXTERNAL_ACTION) before invoking it.
 */
export interface SableNative {
  appInfo(): Promise<{
    appVersion: string;
    electron: string;
    chrome: string;
    node: string;
    platform: string;
    arch: string;
  }>;
  fetchUrl(url: string): Promise<FetchResult>;
  webSearch(query: string): Promise<SearchResult>;
  minimize(): void;
  toggleMaximize(): void;
  closeWindow(): void;
  /** Capture the primary screen as raw base64 PNG (for a vision model). */
  captureScreen(): Promise<string | null>;
  /**
   * Local neural voice, fully offline. Supertonic 3 primary, Kokoro-82M fallback.
   * `status` reports engine health; `synthesize` returns a base64 WAV for the
   * renderer to play. Falls back to the browser voice only if both engines are down.
   */
  tts: {
    status(): Promise<{
      engine: string;
      available: boolean;
      voice?: string;
      dir: string;
      detail?: string;
      speakers?: number;
      health?: {
        available: boolean;
        primary: string;
        active: string | null;
        engines: { id: string; ready: boolean; voices: string[]; detail?: string }[];
        config: Record<string, unknown>;
      };
    }>;
    synthesize(
      text: string,
      opts?: { voice?: string; speed?: number; rate?: number },
    ): Promise<{ ok: boolean; wav?: string; error?: string; engine?: string; fellBack?: boolean }>;
    voiceTest(line: string): Promise<{ engine: string; voice: string; ok: boolean; ms: number; samples?: number; error?: string }[]>;
    voiceConfig(): Promise<Record<string, unknown>>;
    setVoiceConfig(patch: Record<string, unknown>): Promise<Record<string, unknown>>;
  };
  /** Extract text from a PDF (base64) in the main process for ingestion. Fully local. */
  readPdf(base64: string): Promise<{ ok: boolean; text?: string; pages?: number; error?: string }>;
  /** A safe, secret-free snapshot of the desktop shell for the Diagnostics screen. */
  diagnostics(): Promise<Record<string, unknown>>;
  /** Called once the app reaches a healthy state — clears the safe-mode counter. */
  markHealthy(): Promise<boolean>;
  /** Update system status (read-only). Inert by default — see electron/update.ts. */
  updateStatus(): Promise<Record<string, unknown>>;
  /** Manual, owner-gated, read-only update check. Never downloads or applies. */
  checkForUpdates(): Promise<Record<string, unknown>>;
  /** Discord integration (inert until the owner configures it). */
  discord: {
    /** Read-only connection status — never exposes the token. */
    status(): Promise<Record<string, unknown>>;
    /** Forward an allowlisted Sable event to the Discord notifier (main process). */
    notify(type: string, payload: Record<string, unknown>): void;
    /** Register the handler that answers owner-gated slash commands. Returns an unsubscribe. */
    onCommand(handler: (command: string, arg: string) => Promise<string> | string): () => void;
  };
  /**
   * Persistent, origin-independent key/value store (owner identity + durable
   * state). Backed by a file in the OS user-data dir, so it survives dev port
   * drift and the dev→packaged origin change. Values must be JSON-serializable.
   */
  store: {
    get<T>(key: string): Promise<T | null>;
    set(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<void>;
    keys(prefix?: string): Promise<string[]>;
    path(): Promise<string>;
  };
  forge: {
    projectMap(): Promise<unknown>;
    search(query: string, opts?: { glob?: string; limit?: number }): Promise<unknown>;
    read(path: string, opts?: { start?: number; end?: number }): Promise<unknown>;
    listFiles(glob?: string): Promise<string[]>;
    gitInfo(opts?: { limit?: number }): Promise<unknown>;
    diff(path?: string): Promise<unknown>;
    runCheck(check: string): Promise<unknown>;
  };
  /**
   * Self-modification — the ONLY surface is a high-level proposal call plus the
   * owner-approval round-trip and audit stream. No raw file-write/commit crosses
   * into the renderer; all of that stays in the main process behind the policy.
   */
  selfmod: {
    apply(req: unknown): Promise<unknown>;
    classify(edits: unknown, touches?: unknown): Promise<unknown>;
    isEnabled(): Promise<boolean>;
    setEnabled(v: boolean): Promise<boolean>;
    deploy(branch: string): Promise<unknown>;
    respondApproval(id: number, approved: boolean): Promise<void>;
    onApprovalRequest(cb: (req: { id: number; permission: string; reason: string }) => void): () => void;
    onEvent(cb: (event: { type: string; payload: unknown; timestamp?: number }) => void): () => void;
  };
}

const api: SableNative = {
  appInfo: () => ipcRenderer.invoke("sable:appInfo"),
  fetchUrl: (url) => ipcRenderer.invoke("sable:fetchUrl", url),
  webSearch: (query) => ipcRenderer.invoke("sable:webSearch", query),
  minimize: () => ipcRenderer.send("win:minimize"),
  toggleMaximize: () => ipcRenderer.send("win:maximize"),
  closeWindow: () => ipcRenderer.send("win:close"),
  captureScreen: () => ipcRenderer.invoke("vision:captureScreen"),
  tts: {
    status: () => ipcRenderer.invoke("tts:status"),
    synthesize: (text, opts) => ipcRenderer.invoke("tts:synthesize", text, opts),
    voiceTest: (line) => ipcRenderer.invoke("tts:voiceTest", line),
    voiceConfig: () => ipcRenderer.invoke("tts:voiceConfig"),
    setVoiceConfig: (patch) => ipcRenderer.invoke("tts:setVoiceConfig", patch),
  },
  readPdf: (base64) => ipcRenderer.invoke("pdf:extract", base64),
  diagnostics: () => ipcRenderer.invoke("sable:diagnostics"),
  markHealthy: () => ipcRenderer.invoke("sable:markHealthy"),
  updateStatus: () => ipcRenderer.invoke("sable:updateStatus"),
  checkForUpdates: () => ipcRenderer.invoke("sable:checkForUpdates"),
  discord: {
    status: () => ipcRenderer.invoke("sable:discordStatus"),
    notify: (type, payload) => ipcRenderer.send("discord:notify", { type, payload }),
    onCommand: (handler) => {
      const listener = (_e: unknown, req: { id: string; command: string; arg: string }) => {
        Promise.resolve(handler(req.command, req.arg))
          .then((text) => ipcRenderer.send(`discord:commandResult:${req.id}`, text))
          .catch(() => ipcRenderer.send(`discord:commandResult:${req.id}`, "Command failed."));
      };
      ipcRenderer.on("discord:command", listener);
      return () => ipcRenderer.removeListener("discord:command", listener);
    },
  },
  store: {
    get: (key) => ipcRenderer.invoke("store:get", key),
    set: (key, value) => ipcRenderer.invoke("store:set", key, value),
    delete: (key) => ipcRenderer.invoke("store:delete", key),
    keys: (prefix) => ipcRenderer.invoke("store:keys", prefix),
    path: () => ipcRenderer.invoke("store:path"),
  },
  forge: {
    projectMap: () => ipcRenderer.invoke("forge:projectMap"),
    search: (query, opts) => ipcRenderer.invoke("forge:search", query, opts),
    read: (p, opts) => ipcRenderer.invoke("forge:read", p, opts),
    listFiles: (glob) => ipcRenderer.invoke("forge:listFiles", glob),
    gitInfo: (opts) => ipcRenderer.invoke("forge:gitInfo", opts),
    diff: (p) => ipcRenderer.invoke("forge:diff", p),
    runCheck: (check) => ipcRenderer.invoke("forge:runCheck", check),
  },
  selfmod: {
    apply: (req) => ipcRenderer.invoke("forge:selfmod:apply", req),
    classify: (edits, touches) => ipcRenderer.invoke("forge:selfmod:classify", edits, touches),
    isEnabled: () => ipcRenderer.invoke("forge:selfmod:isEnabled"),
    setEnabled: (v) => ipcRenderer.invoke("forge:selfmod:setEnabled", v),
    deploy: (branch) => ipcRenderer.invoke("forge:selfmod:deploy", branch),
    respondApproval: (id, approved) => ipcRenderer.invoke("forge:selfmod:approvalResponse", id, approved),
    onApprovalRequest: (cb) => {
      const h = (_e: unknown, req: { id: number; permission: string; reason: string }) => cb(req);
      ipcRenderer.on("forge:selfmod:approvalRequest", h);
      return () => ipcRenderer.removeListener("forge:selfmod:approvalRequest", h);
    },
    onEvent: (cb) => {
      const h = (_e: unknown, event: { type: string; payload: unknown }) => cb(event);
      ipcRenderer.on("forge:selfmod:event", h);
      return () => ipcRenderer.removeListener("forge:selfmod:event", h);
    },
  },
};

contextBridge.exposeInMainWorld("sableNative", api);
