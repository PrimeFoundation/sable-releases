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
  forge: {
    projectMap(): Promise<unknown>;
    search(query: string, opts?: { glob?: string; limit?: number }): Promise<unknown>;
    read(path: string, opts?: { start?: number; end?: number }): Promise<unknown>;
    listFiles(glob?: string): Promise<string[]>;
    gitInfo(opts?: { limit?: number }): Promise<unknown>;
    diff(path?: string): Promise<unknown>;
    runCheck(check: string): Promise<unknown>;
  };
}

const api: SableNative = {
  appInfo: () => ipcRenderer.invoke("sable:appInfo"),
  fetchUrl: (url) => ipcRenderer.invoke("sable:fetchUrl", url),
  webSearch: (query) => ipcRenderer.invoke("sable:webSearch", query),
  minimize: () => ipcRenderer.send("win:minimize"),
  toggleMaximize: () => ipcRenderer.send("win:maximize"),
  closeWindow: () => ipcRenderer.send("win:close"),
  forge: {
    projectMap: () => ipcRenderer.invoke("forge:projectMap"),
    search: (query, opts) => ipcRenderer.invoke("forge:search", query, opts),
    read: (p, opts) => ipcRenderer.invoke("forge:read", p, opts),
    listFiles: (glob) => ipcRenderer.invoke("forge:listFiles", glob),
    gitInfo: (opts) => ipcRenderer.invoke("forge:gitInfo", opts),
    diff: (p) => ipcRenderer.invoke("forge:diff", p),
    runCheck: (check) => ipcRenderer.invoke("forge:runCheck", check),
  },
};

contextBridge.exposeInMainWorld("sableNative", api);
