import { SableCore } from "@sable/core";
import { LocalStorageAdapter } from "./LocalStorageAdapter";
import type { SableNative } from "../../electron/preload";

/**
 * The single Sable instance for this window.
 *
 * ARCHITECTURE SEAM: today the UI holds a SableCore directly (in-process). The
 * UI only ever calls the small public surface of SableCore — the same surface
 * an IPC-backed proxy would expose. To move the intelligence into the Electron
 * main process (recommended once real, credentialed providers are used), this
 * file is the only thing that changes: instantiate a proxy that forwards to
 * main over IPC instead of `new SableCore(...)`. No component changes.
 */
export const sable = new SableCore({
  storage: new LocalStorageAdapter(),
  // Secrets are NOT injected in the renderer. Real providers configured at
  // runtime via Settings keep their key in memory only.
  env: {},
});

declare global {
  interface Window {
    sableNative?: SableNative;
  }
}

export async function nativeInfo() {
  try {
    return await window.sableNative?.appInfo();
  } catch {
    return undefined;
  }
}
