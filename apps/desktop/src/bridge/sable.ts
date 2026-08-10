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
  type SelfModifyProvider,
  type SelfModResult,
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
 * Self-modification bridge — forwards a proposal to the main process, where the
 * real SelfModifier + MutationProvider run. The renderer holds no write power;
 * it can only submit a proposal and answer approval prompts. Absent in the
 * browser preview, so the self_modify tool isn't registered there.
 */
const selfModify: SelfModifyProvider | undefined =
  typeof window !== "undefined" && window.sableNative
    ? {
        apply: (proposal) => window.sableNative!.selfmod.apply(proposal) as Promise<SelfModResult>,
        isEnabled: () => window.sableNative!.selfmod.isEnabled(),
        setEnabled: (v) => window.sableNative!.selfmod.setEnabled(v),
      }
    : undefined;

// Answer the main process's owner-approval prompts for PROTECTED self-changes.
// Interim UI: a clear blocking confirm. (A dedicated in-app modal is a follow-up.)
if (typeof window !== "undefined" && window.sableNative) {
  window.sableNative.selfmod.onApprovalRequest((req) => {
    const approved = window.confirm(
      `Sable is requesting approval to modify a PROTECTED part of itself.\n\n${req.reason}\n\n` +
        `Approve this change? (It will still be validated on an isolated branch before anything is kept.)`,
    );
    void window.sableNative!.selfmod.respondApproval(req.id, approved);
  });
}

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
  selfModify,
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
