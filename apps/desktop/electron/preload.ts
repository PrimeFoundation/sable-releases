import { contextBridge, ipcRenderer } from "electron";

/**
 * The privileged bridge. Only a tiny, explicit surface crosses into the
 * renderer — native app/runtime info. Everything else Sable does runs in the
 * renderer against @sable/core for v0.1. When core migrates to the main
 * process, this file grows into the full IPC transport behind SableBridge.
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
}

const api: SableNative = {
  appInfo: () => ipcRenderer.invoke("sable:appInfo"),
};

contextBridge.exposeInMainWorld("sableNative", api);
