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
  OllamaEmbeddingProvider,
} from "@sable/core";
import { PersistentStorageAdapter } from "./PersistentStorageAdapter";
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
// Self-engineering (Forge/Sentinel/AutoRepair) operates on the SOURCE REPO, which
// only exists in a dev checkout — NOT inside an installed app. In a packaged build
// the repo is absent, so `npm run typecheck`/`test` would fail every Sentinel cycle
// and spam "typecheck failing". Gate the whole Forge surface to dev builds so the
// installed app never runs repo checks. (Production self-evolution will come via the
// signed update system, not local source edits.)
const isDevBuild = typeof import.meta !== "undefined" && Boolean(import.meta.env?.DEV);

const forge: ForgeProvider | undefined =
  isDevBuild && typeof window !== "undefined" && window.sableNative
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
  isDevBuild && typeof window !== "undefined" && window.sableNative
    ? {
        apply: (proposal) => window.sableNative!.selfmod.apply(proposal) as Promise<SelfModResult>,
        isEnabled: () => window.sableNative!.selfmod.isEnabled(),
        setEnabled: (v) => window.sableNative!.selfmod.setEnabled(v),
        deploy: (branch) => window.sableNative!.selfmod.deploy(branch) as Promise<{ status: string; detail: string; commit?: string }>,
      }
    : undefined;

/**
 * Protected self-modification approvals are surfaced as an in-app modal by the
 * React layer (see useSable → SelfModApproval), which listens on
 * window.sableNative.selfmod.onApprovalRequest and replies over IPC.
 *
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
  // Owner identity + all durable state live in the main-process file store
  // (origin-independent), not per-origin localStorage. This is what makes
  // ownership survive port drift and dev→packaged transitions. Legacy
  // localStorage data is migrated in on first run.
  storage: new PersistentStorageAdapter(),
  // Secrets are NOT injected in the renderer. Real providers configured at
  // runtime via Settings keep their key in memory only.
  env: {},
  net,
  forge,
  selfModify,
  // Local, private semantic recall. Falls back to confidence ranking until the
  // embed model is pulled (`ollama pull nomic-embed-text`).
  embedder: new OllamaEmbeddingProvider(),
  skills: bundledSkills,
  // Recovery mode: main appends ?safe=1 after repeated failed launches, so the
  // core skips its risky background subsystems until the app proves healthy.
  safeMode: typeof window !== "undefined" && new URLSearchParams(window.location.search).get("safe") === "1",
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
