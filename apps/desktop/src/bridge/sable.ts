import {
  SableCore,
  type NetProvider,
  type ForgeProvider,
  type ProjectMap,
  type SearchHit,
  type SourceFile,
  type GitInfo,
  type CheckName,
  type CheckResult,
} from "@sable/core";
import { LocalStorageAdapter } from "./LocalStorageAdapter";
import { bundledSkills } from "../skills";
import type { SableNative } from "../../electron/preload";

/**
 * Privileged network access, bridged from the Electron main process. Present
 * only when running inside the desktop shell (window.sableNative). In a plain
 * browser preview it's absent, so the web tools simply aren't registered.
 */
const net: NetProvider | undefined =
  typeof window !== "undefined" && window.sableNative
    ? {
        fetchUrl: (url) => window.sableNative!.fetchUrl(url),
        webSearch: (query) => window.sableNative!.webSearch(query),
      }
    : undefined;

/**
 * The Forge (self-engineering) bridge — privileged, from the Electron main
 * process. Present only in the desktop shell with a source tree; absent in the
 * browser preview, so self-inspection tools simply aren't registered there.
 */
const forge: ForgeProvider | undefined =
  typeof window !== "undefined" && window.sableNative
    ? {
        projectMap: () => window.sableNative!.forge.projectMap() as Promise<ProjectMap>,
        search: (query, opts) => window.sableNative!.forge.search(query, opts) as Promise<SearchHit[]>,
        readSource: (path, opts) => window.sableNative!.forge.read(path, opts) as Promise<SourceFile>,
        listFiles: (glob) => window.sableNative!.forge.listFiles(glob),
        gitInfo: (opts) => window.sableNative!.forge.gitInfo(opts) as Promise<GitInfo>,
        diff: (path) => window.sableNative!.forge.diff(path) as Promise<{ diff: string; truncated: boolean }>,
        runCheck: (check: CheckName) => window.sableNative!.forge.runCheck(check) as Promise<CheckResult>,
      }
    : undefined;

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
  net,
  forge,
  skills: bundledSkills,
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
