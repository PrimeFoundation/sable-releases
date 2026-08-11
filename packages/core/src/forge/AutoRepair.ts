/**
 * AUTOREPAIR — full-auto self-healing. When the Sentinel detects a regression,
 * this drives the fix all the way to shipped, with NO human in the loop. Safety
 * comes from RIGOR, not supervision:
 *
 *   propose fix (model) → apply on an isolated branch, validated by a GAUNTLET
 *   (typecheck + tests run TWICE + build) → deploy (re-validated on master,
 *   auto-rollback) → done.
 *
 * Why the gauntlet beats a human glance:
 *   • tests run twice → a fix that only passes by luck (flaky/non-deterministic)
 *     is caught.
 *   • the FULL suite runs → a fix that breaks something unrelated is caught.
 *   • build runs → a fix that type-checks but doesn't build is caught.
 *   • deploy re-validates on master and hard-rolls-back → a bad merge is caught.
 * Nothing broken is ever kept; a fix that can't prove itself is discarded.
 *
 * Guardrails against runaway loops (not against shipping): a per-issue attempt
 * cap, so a regression the model can't fix is left for the owner instead of being
 * retried forever.
 */
import type { EventBus } from "../events/EventBus.js";
import type { CheckName } from "./Forge.js";
import type { SelfEdit, SelfModifyProvider } from "./SelfModifier.js";
import type { DetectedIssue } from "./Sentinel.js";
import { extractReferences, primarySuspects } from "./diagnose.js";
import { regressionSignature, type RegressionMemory } from "./RegressionMemory.js";

/** Produces candidate edits for a detected regression (the model, in production). */
export type FixProposer = (issue: DetectedIssue) => Promise<SelfEdit[] | null>;

export type RepairStatus = "deployed" | "validation-failed" | "no-fix" | "gave-up" | "blocked";

export interface RepairResult {
  status: RepairStatus;
  check: CheckName;
  branch?: string;
  commit?: string;
  detail: string;
  /** True when this exact regression had been repaired before (a fragile spot). */
  recurring?: boolean;
}

export interface AutoRepairOptions {
  maxAttemptsPerIssue?: number;
  /** The branch-side gauntlet. Repeats/variety here are the "smart" safety.
   *  (Deploy re-validates separately on master, in the main process.) */
  validationChecks?: CheckName[];
}

const DEFAULT_VALIDATION: CheckName[] = ["typecheck", "test", "test", "build"];

export class AutoRepair {
  private readonly attempts = new Map<string, number>();

  constructor(
    private readonly proposeFix: FixProposer,
    private readonly selfModify: SelfModifyProvider,
    private readonly events: EventBus,
    private readonly opts: AutoRepairOptions = {},
    private readonly regression?: RegressionMemory,
    private readonly now: () => number = Date.now,
  ) {}

  /** Attempt to fully repair one detected regression. Never throws. */
  async repair(issue: DetectedIssue): Promise<RepairResult> {
    const key = issue.check;
    const max = this.opts.maxAttemptsPerIssue ?? 2;
    const n = this.attempts.get(key) ?? 0;
    if (n >= max) {
      return this.done(key, "gave-up", `Reached ${max} auto-repair attempts for "${key}"; leaving it for the owner.`);
    }
    this.attempts.set(key, n + 1);
    this.events.emit("AUTO_REPAIR_STARTED", { check: key, attempt: n + 1 });

    let edits: SelfEdit[] | null = null;
    try {
      edits = await this.proposeFix(issue);
    } catch {
      edits = null;
    }
    if (!edits || edits.length === 0) {
      return this.done(key, "no-fix", `No fix could be produced for the "${key}" regression.`);
    }

    // Apply on an isolated branch, gated by the rigorous validation gauntlet.
    const validationChecks = this.opts.validationChecks ?? DEFAULT_VALIDATION;
    const applied = await this.selfModify.apply({
      summary: `auto-repair: ${key} regression`,
      edits,
      checks: validationChecks,
    });
    if (applied.status === "blocked") {
      return this.done(key, "blocked", "Self-modification is disabled — cannot auto-repair.");
    }
    if (applied.status !== "applied" || !applied.branch) {
      return this.done(key, "validation-failed", `Proposed fix failed the validation gauntlet (${applied.status}); discarded. ${applied.detail}`);
    }

    // Full-auto deploy: re-validate on master, health-checked, auto-rollback.
    if (!this.selfModify.deploy) {
      return this.done(key, "validation-failed", `Fix validated on ${applied.branch} but deploy is unavailable here.`, applied.branch);
    }
    const deployed = await this.selfModify.deploy(applied.branch);
    if (deployed.status === "deployed") {
      this.attempts.delete(key); // resolved — reset the counter
      // Remember this repair. If we'd fixed the same signature before, it's a
      // recurring regression — a fragile area worth the owner's attention.
      let recurring = false;
      if (this.regression) {
        const sig = regressionSignature(key, primarySuspects(extractReferences(issue.output)).map((r) => r.path));
        recurring = (this.regression.seen(sig)?.count ?? 0) >= 1;
        this.regression.record(sig, `auto-repair: ${key}`, this.now(), applied.branch);
      }
      const res = this.done(key, "deployed", deployed.detail, applied.branch, deployed.commit);
      return { ...res, recurring };
    }
    return this.done(key, "validation-failed", `Fix validated but not shipped: ${deployed.detail}`, applied.branch);
  }

  private done(check: string, status: RepairStatus, detail: string, branch?: string, commit?: string): RepairResult {
    this.events.emit("AUTO_REPAIR_DONE", { check, status, branch, commit });
    return { status, check: check as CheckName, branch, commit, detail };
  }
}
