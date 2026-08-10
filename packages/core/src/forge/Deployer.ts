/**
 * THE DEPLOYER (Phase 5) — promotes a validated self-modification branch into the
 * live base branch, re-validates it there (health check), and rolls back on any
 * failure. This is the last step of the self-improvement loop: a fix that Sable
 * made and validated in isolation becomes part of the running codebase — or is
 * cleanly reverted, never left half-applied.
 *
 * Safety, by construction:
 *   • Protected changes require the owner's DEPLOY approval; open-tier may deploy
 *     autonomously (the caller passes requiresApproval from the change's tier).
 *   • The base HEAD is recorded BEFORE merging, so rollback is exact.
 *   • A merge conflict aborts and leaves the base untouched.
 *   • Post-merge validation runs on the base; if it fails, the base is reset to
 *     the recorded HEAD. "Deployed" only ever means "merged AND still green."
 *
 * It never restarts the process — promoting code and reloading a running app are
 * separate concerns. This makes the change part of the codebase; picking it up is
 * a deliberate, separate step.
 */
import { Permission } from "@sable/shared";
import type { EventBus } from "../events/EventBus.js";
import type { PermissionManager } from "../permissions/PermissionManager.js";
import type { CheckName } from "./Forge.js";
import type { MutationProvider } from "./MutationProvider.js";

export type DeployStatus = "deployed" | "rolled-back" | "failed" | "rejected" | "blocked";

export interface DeployResult {
  status: DeployStatus;
  branch: string;
  commit?: string;
  failedCheck?: CheckName;
  detail: string;
}

export interface DeployOptions {
  /** Protected changes must be approved by the owner before deploy. */
  requiresApproval?: boolean;
  /** Validation to run on the base after merging. Order matters (cheapest first). */
  checks?: CheckName[];
  summary?: string;
  traceId?: string;
}

const DEFAULT_CHECKS: CheckName[] = ["typecheck", "test"];

export class Deployer {
  constructor(
    private readonly mutation: MutationProvider | undefined,
    private readonly permissions: PermissionManager,
    private readonly events: EventBus,
  ) {}

  get available(): boolean {
    return Boolean(this.mutation?.mergeBranch && this.mutation?.revParse && this.mutation?.resetHard);
  }

  /**
   * Promote `branch` into `base`, health-check, and roll back on failure.
   */
  async deploy(branch: string, base: string, opts: DeployOptions = {}): Promise<DeployResult> {
    const m = this.mutation;
    if (!m || !m.mergeBranch || !m.revParse || !m.resetHard) {
      return { status: "blocked", branch, detail: "Deploy is unavailable in this environment (no deploy-capable backend)." };
    }

    if (opts.requiresApproval) {
      const approved = await this.permissions.check({
        permission: Permission.DEPLOY,
        requestedBy: "Deployer",
        reason: `Deploy protected change to ${base}: ${opts.summary ?? branch}.`,
      });
      if (!approved) {
        this.events.emit("DEPLOY_REJECTED", { branch, base }, opts.traceId);
        return { status: "rejected", branch, detail: "Owner approval was not granted for this deploy." };
      }
    }

    // Land on the base and record the exact rollback point BEFORE merging.
    await m.switchBranch(base);
    const baseHead = await m.revParse("HEAD");

    // Merge. A conflict aborts and leaves base untouched.
    const merge = await m.mergeBranch(branch);
    if (!merge.ok) {
      return {
        status: "failed",
        branch,
        detail: merge.conflict
          ? `Merge conflict promoting ${branch} into ${base}; base left untouched.`
          : `Could not merge ${branch} into ${base}: ${merge.detail ?? "unknown"}.`,
      };
    }

    // Health check on the base. Any failure rolls the base back exactly.
    const checks = opts.checks ?? DEFAULT_CHECKS;
    for (const check of checks) {
      const res = await m.runCheck(check);
      if (!res.ok) {
        await m.resetHard(baseHead);
        this.events.emit("DEPLOY_ROLLED_BACK", { branch, base, failedCheck: check, output: res.output }, opts.traceId);
        return {
          status: "rolled-back",
          branch,
          failedCheck: check,
          detail: `Post-deploy validation failed at "${check}"; ${base} rolled back to ${baseHead.slice(0, 8)}. Nothing shipped.`,
        };
      }
    }

    const commit = await m.revParse("HEAD");
    // Clean up the now-merged work branch (best effort).
    await m.discardBranch(branch).catch(() => {});
    this.events.emit("DEPLOY_APPLIED", { branch, base, commit }, opts.traceId);
    return {
      status: "deployed",
      branch,
      commit,
      detail: `Promoted ${branch} into ${base} (${commit.slice(0, 8)}) and validated. Live in the codebase; a restart applies main-process changes.`,
    };
  }
}
