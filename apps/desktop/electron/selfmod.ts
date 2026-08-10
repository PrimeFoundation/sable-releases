/**
 * SELF-MODIFICATION ACTIVATION (main process).
 *
 * This is where Sable's self-modification actually runs — deliberately in MAIN,
 * next to the privileged MutationProvider, so raw write primitives NEVER cross
 * into the renderer. The renderer can submit only one thing: a proposal. Main
 * classifies it (Constitution + policy), gates protected changes behind the
 * owner's approval (round-tripped to the renderer), applies open-tier changes on
 * an isolated, validated, reversible branch, and audits every attempt.
 *
 * Two independent safety controls:
 *   1. MASTER SWITCH (`enabled`) — default OFF. While off, nothing self-modifies,
 *      whatever the policy says. The owner turns it on explicitly.
 *   2. The tiered policy — open-tier autonomous, protected-tier owner-approved.
 *
 * The SelfModifier and policy come from @sable/core (framework-agnostic), so the
 * exact same, unit-tested brain runs here — no logic is duplicated.
 */
import { app, BrowserWindow, type WebContents } from "electron";
import fs from "node:fs";
import path from "node:path";
import {
  SelfModifier,
  Deployer,
  PermissionManager,
  EventBus,
  type MutationProvider,
  type SelfEdit,
  type SelfModResult,
  type DeployResult,
  type CheckName,
  type RiskTag,
  type PermissionBroker,
  type PermissionRequest,
} from "@sable/core";
import * as mutate from "./mutate.js";

/** Wrap the privileged main-process primitives as the core MutationProvider. */
const mutation: MutationProvider = {
  currentBranch: () => mutate.currentBranch(),
  createWorkBranch: (name) => mutate.createWorkBranch(name),
  writeFile: (p, content) => mutate.writeFile(p, content),
  deleteFile: (p) => mutate.deleteFile(p),
  commit: (message, paths) => mutate.commit(message, paths),
  runCheck: (c: CheckName) => mutate.runCheck(c) as ReturnType<MutationProvider["runCheck"]>,
  switchBranch: (b) => mutate.switchBranch(b),
  discardBranch: (b) => mutate.discardBranch(b),
  revParse: (ref) => mutate.revParse(ref),
  mergeBranch: (b) => mutate.mergeBranch(b),
  resetHard: (ref) => mutate.resetHard(ref),
};

/**
 * A permission broker that asks the OWNER, in the renderer, to approve a
 * protected self-modification. Deny-safe: if the renderer never answers within
 * the timeout, the change is denied.
 */
class OwnerApprovalBroker implements PermissionBroker {
  private seq = 0;
  private readonly pending = new Map<number, (v: boolean) => void>();

  constructor(private readonly target: () => WebContents | null) {}

  request(req: PermissionRequest): Promise<boolean> {
    const wc = this.target();
    if (!wc) return Promise.resolve(false); // no UI to ask → deny
    const id = ++this.seq;
    return new Promise<boolean>((resolve) => {
      const done = (v: boolean) => {
        if (this.pending.delete(id)) resolve(v);
      };
      this.pending.set(id, done);
      wc.send("forge:selfmod:approvalRequest", { id, permission: req.permission, reason: req.reason });
      // Deny by default after 2 minutes of no answer.
      setTimeout(() => done(false), 120_000);
    });
  }

  resolve(id: number, approved: boolean): void {
    this.pending.get(id)?.(approved);
  }
}

function focusedWebContents(): WebContents | null {
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null;
  return win?.webContents ?? null;
}

const events = new EventBus();
const broker = new OwnerApprovalBroker(focusedWebContents);
const permissions = new PermissionManager(events, broker);
const modifier = new SelfModifier(mutation, permissions, events);
const deployer = new Deployer(mutation, permissions, events);

// Forward every self-modification / deploy audit event to the renderer.
events.onAny((e) => {
  if (e.type.startsWith("SELF_MOD_") || e.type.startsWith("DEPLOY_")) focusedWebContents()?.send("forge:selfmod:event", e);
});

// --- Master switch (persisted; default OFF until the owner enables it once) ---
function stateFile(): string {
  return path.join(app.getPath("userData"), "selfmod.json");
}
function loadEnabled(): boolean {
  try {
    return JSON.parse(fs.readFileSync(stateFile(), "utf8"))?.enabled === true;
  } catch {
    return false;
  }
}
function saveEnabled(v: boolean): void {
  try {
    fs.writeFileSync(stateFile(), JSON.stringify({ enabled: v }), "utf8");
  } catch {
    /* best effort — falls back to in-memory only */
  }
}

let enabled = loadEnabled();
export function isEnabled(): boolean {
  return enabled;
}
export function setEnabled(v: boolean): boolean {
  enabled = Boolean(v);
  saveEnabled(enabled); // remember the owner's choice across restarts
  focusedWebContents()?.send("forge:selfmod:event", { type: "SELF_MOD_ENABLED_CHANGED", payload: { enabled }, timestamp: 0 });
  return enabled;
}

/** Resolve a pending owner approval (called from the renderer's response). */
export function resolveApproval(id: number, approved: boolean): void {
  broker.resolve(id, approved);
}

export interface ProposalRequest {
  summary: string;
  edits: SelfEdit[];
  touches?: RiskTag[];
  checks?: CheckName[];
}

/** The ONE high-level entry point exposed to the renderer. */
export async function applyProposal(req: ProposalRequest): Promise<SelfModResult> {
  const preview = modifier.classify(req.edits, req.touches);
  if (!enabled) {
    return {
      status: "blocked",
      decision: preview,
      detail: "Self-modification is disabled (master switch OFF). The owner must enable it before Sable can change its own code.",
    };
  }
  return modifier.apply(req.edits, { summary: req.summary, touches: req.touches, checks: req.checks });
}

/** Classify a proposal without applying anything (safe preview). */
export function classify(edits: SelfEdit[], touches?: RiskTag[]) {
  return modifier.classify(edits, touches);
}

/**
 * Promote a validated branch into the running codebase (Phase 5). Owner-invoked
 * (admin-gated) and only when the master switch is on. Health-checked with
 * auto-rollback. Owner initiation is the approval, so requiresApproval is false.
 */
export async function deployBranch(branch: string): Promise<DeployResult> {
  if (!enabled) {
    return { status: "blocked", branch, detail: "Self-modification is disabled (master switch OFF)." };
  }
  const base = await mutation.currentBranch();
  return deployer.deploy(branch, base, { requiresApproval: false, summary: `owner deploy of ${branch}` });
}
