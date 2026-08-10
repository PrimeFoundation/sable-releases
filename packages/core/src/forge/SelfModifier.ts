/**
 * THE SELF-MODIFIER — the lifecycle brain that turns a proposed change into a
 * validated, reversible commit on an ISOLATED branch. It is the one component
 * allowed to drive source changes to Sable, and it does so only through the
 * Constitution + policy + validation gauntlet.
 *
 * Lifecycle:
 *   classify (policy) → [protected? require owner approval] → isolate (branch)
 *     → apply edits → VALIDATE (typecheck + tests) → commit  OR  auto-rollback
 *
 * Guarantees, by construction:
 *   • Protected changes never proceed without the owner's approval.
 *   • No change — open OR protected — is ever kept unless validation passes.
 *   • Everything happens on a throwaway branch, so a failed or bad change is
 *     discarded, never left in the working tree.
 *   • Every attempt emits an auditable event.
 *
 * This is the DECISION + CONTROL layer. Applying a validated branch to the
 * running system (deploy) is a separate, later phase and is not done here.
 */
import { Permission } from "@sable/shared";
import type { EventBus } from "../events/EventBus.js";
import type { PermissionManager } from "../permissions/PermissionManager.js";
import type { CheckName } from "./Forge.js";
import type { MutationProvider } from "./MutationProvider.js";
import { SelfModificationPolicy, type ChangeProposal, type PolicyDecision, type RiskTag } from "./policy.js";
import { isSafeEditPath } from "./constitution.js";

export type SelfEdit =
  | { path: string; kind: "modify" | "create"; content: string }
  | { path: string; kind: "delete" };

/**
 * The seam a host exposes so the model-driven loop can PROPOSE a self-change
 * without holding any write power itself. In the desktop app this forwards to
 * the main process, where the real SelfModifier + MutationProvider live; the
 * renderer never touches disk. Absent outside the desktop shell.
 */
export interface SelfModifyProvider {
  apply(proposal: { summary: string; edits: SelfEdit[]; touches?: RiskTag[]; checks?: CheckName[] }): Promise<SelfModResult>;
  /** Read the master switch (whether self-modification is enabled at all). */
  isEnabled?(): Promise<boolean>;
  /** Flip the master switch. Owner-only in practice (admin-gated). */
  setEnabled?(v: boolean): Promise<boolean>;
  /** Promote a validated branch into the running codebase (Phase 5), health-checked. */
  deploy?(branch: string): Promise<{ status: string; detail: string; commit?: string }>;
}

export type SelfModStatus = "applied" | "reverted" | "rejected" | "blocked";

export interface SelfModResult {
  status: SelfModStatus;
  decision: PolicyDecision;
  branch?: string;
  commit?: string;
  failedCheck?: CheckName;
  detail: string;
}

export interface ApplyOptions {
  summary: string;
  /** Self-declared risk tags forwarded to the policy (e.g. "network"). */
  touches?: RiskTag[];
  /** Which validation checks must pass. Order matters (cheapest first). */
  checks?: CheckName[];
  /** Correlates events for one attempt. */
  traceId?: string;
}

const DEFAULT_CHECKS: CheckName[] = ["typecheck", "test"];

export class SelfModifier {
  private readonly policy = new SelfModificationPolicy();

  constructor(
    private readonly mutation: MutationProvider | undefined,
    private readonly permissions: PermissionManager,
    private readonly events: EventBus,
  ) {}

  /** True when a privileged mutation backend is present (dev environment). */
  get available(): boolean {
    return this.mutation !== undefined;
  }

  /** Classify a change without touching anything. Safe to call anytime. */
  classify(edits: SelfEdit[], touches?: RiskTag[]): PolicyDecision {
    return this.policy.classify(toProposal(edits, "(preview)", touches));
  }

  /**
   * Attempt a self-modification through the full gauntlet. Returns a typed
   * outcome; it never throws for an ordinary rejection/revert.
   */
  async apply(edits: SelfEdit[], opts: ApplyOptions): Promise<SelfModResult> {
    const proposal = toProposal(edits, opts.summary, opts.touches);
    const decision = this.policy.classify(proposal);
    this.events.emit("SELF_MOD_PROPOSED", { summary: opts.summary, decision }, opts.traceId);

    // Path safety FIRST — before classification can be trusted. A path that could
    // escape the repo or traverse into a protected area (../) is refused outright,
    // so nothing can be laundered past the Constitution.
    if (edits.length === 0) {
      return this.reject(decision, "No edits were provided.", "blocked", opts.traceId);
    }
    const badPath = edits.find((e) => !isSafeEditPath(e.path));
    if (badPath) {
      return this.reject(decision, `Unsafe edit path refused: "${badPath.path}". Paths must be plain repo-relative (no absolute, ~, drive letter, or ".." segments).`, "blocked", opts.traceId);
    }

    if (!this.mutation) {
      return this.reject(decision, "Self-modification is unavailable in this environment (no mutation backend).", "blocked", opts.traceId);
    }

    // Protected tier: the owner must authorize, however safe the change looks.
    if (decision.requiresApproval) {
      const approved = await this.permissions.check({
        permission: Permission.SELF_MODIFY,
        requestedBy: "SelfModifier",
        reason: `Protected self-modification: ${opts.summary}. ${decision.reasons.join("; ")}`,
      });
      if (!approved) {
        return this.reject(decision, "Owner approval was not granted for this protected change.", "rejected", opts.traceId);
      }
    }

    // Isolate: all work happens on a throwaway branch off the current HEAD.
    const base = await this.mutation.currentBranch();
    const branchName = workBranchName(opts.summary);
    let branch: string;
    try {
      ({ branch } = await this.mutation.createWorkBranch(branchName));
    } catch (e) {
      return this.reject(decision, `Could not create an isolated work branch: ${errmsg(e)}`, "blocked", opts.traceId);
    }

    // Apply the edits, then validate. Any failure => discard the branch.
    try {
      for (const edit of edits) {
        if (edit.kind === "delete") await this.mutation.deleteFile(edit.path);
        else await this.mutation.writeFile(edit.path, edit.content);
      }

      const checks = opts.checks ?? DEFAULT_CHECKS;
      for (const check of checks) {
        const res = await this.mutation.runCheck(check);
        if (!res.ok) {
          await this.rollback(branch, base);
          const detail = `Validation failed at "${check}" (exit ${res.exitCode}${res.timedOut ? ", timed out" : ""}). Change discarded; working tree restored.`;
          this.events.emit("SELF_MOD_REVERTED", { summary: opts.summary, branch, failedCheck: check, output: res.output }, opts.traceId);
          return { status: "reverted", decision, branch, failedCheck: check, detail };
        }
      }

      const { hash } = await this.mutation.commit(commitMessage(opts.summary, decision), edits.map((e) => e.path));
      // Leave the validated change on its isolated branch; return to base so the
      // working checkout is untouched until a later, separate deploy step.
      await this.mutation.switchBranch(base);
      this.events.emit("SELF_MOD_APPLIED", { summary: opts.summary, branch, commit: hash, tier: decision.tier }, opts.traceId);
      return {
        status: "applied",
        decision,
        branch,
        commit: hash,
        detail: `Validated ${decision.tier}-tier change committed on isolated branch ${branch} (${hash}). Not yet deployed.`,
      };
    } catch (e) {
      // Anything unexpected: best-effort rollback, report honestly.
      await this.rollback(branch, base).catch(() => {});
      return this.reject(decision, `Self-modification failed and was rolled back: ${errmsg(e)}`, "reverted", opts.traceId, branch);
    }
  }

  private async rollback(branch: string, base: string): Promise<void> {
    if (!this.mutation) return;
    await this.mutation.switchBranch(base);
    await this.mutation.discardBranch(branch);
  }

  private reject(
    decision: PolicyDecision,
    detail: string,
    status: SelfModStatus,
    traceId?: string,
    branch?: string,
  ): SelfModResult {
    if (status === "rejected") this.events.emit("SELF_MOD_REJECTED", { detail, decision }, traceId);
    return { status, decision, detail, branch };
  }
}

function toProposal(edits: SelfEdit[], summary: string, touches?: RiskTag[]): ChangeProposal {
  return {
    summary,
    touches,
    files: edits.map((e) => ({ path: e.path, kind: e.kind })),
  };
}

/** A stable, human-readable work-branch name. No timestamp (kept deterministic). */
function workBranchName(summary: string): string {
  const slug = summary
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "change";
  return `forge/${slug}`;
}

function commitMessage(summary: string, decision: PolicyDecision): string {
  return [
    `forge(self): ${summary}`,
    "",
    `Tier: ${decision.tier}. Validated before commit. Applied by Sable's Forge on an isolated branch.`,
  ].join("\n");
}

function errmsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
