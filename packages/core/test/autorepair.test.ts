import { describe, it, expect } from "vitest";
import { EventBus } from "../src/events/EventBus.js";
import { AutoRepair } from "../src/forge/AutoRepair.js";
import type { SelfEdit, SelfModifyProvider, SelfModResult } from "../src/forge/SelfModifier.js";
import type { DetectedIssue } from "../src/forge/Sentinel.js";

const ISSUE: DetectedIssue = { check: "test", at: 1, output: "FAIL: expected 15 got 0", isNew: true };
const EDIT: SelfEdit[] = [{ path: "packages/core/src/demo/x.ts", kind: "modify", content: "// fixed" }];

/** A configurable SelfModifyProvider stub recording how it was called. */
function provider(opts: {
  apply?: SelfModResult["status"];
  deploy?: string;
  captureChecks?: (checks: unknown) => void;
}): SelfModifyProvider {
  return {
    async apply(p) {
      opts.captureChecks?.(p.checks);
      const status = opts.apply ?? "applied";
      return { status, decision: { tier: "open", requiresApproval: false, requiresValidation: true, autonomousDeployAllowed: true, reasons: [], protectedHits: [] }, branch: status === "applied" ? "forge/auto" : undefined, commit: "c1", detail: status };
    },
    async deploy(_branch) {
      return { status: opts.deploy ?? "deployed", detail: opts.deploy ?? "deployed", commit: "d1" };
    },
  };
}

describe("AutoRepair — full-auto with a rigorous gauntlet", () => {
  it("ships a good fix: apply (gauntlet) → deploy → deployed", async () => {
    let checks: unknown;
    const p = provider({ apply: "applied", deploy: "deployed", captureChecks: (c) => (checks = c) });
    const ar = new AutoRepair(async () => EDIT, p, new EventBus());
    const res = await ar.repair(ISSUE);
    expect(res.status).toBe("deployed");
    expect(res.commit).toBe("d1");
    // The gauntlet runs tests more than once + build (the "smart" safety).
    expect(checks).toEqual(["typecheck", "test", "test", "build"]);
  });

  it("discards a fix that fails the validation gauntlet (never shipped)", async () => {
    let deployCalled = false;
    const p: SelfModifyProvider = {
      async apply() {
        return { status: "reverted", decision: { tier: "open", requiresApproval: false, requiresValidation: true, autonomousDeployAllowed: true, reasons: [], protectedHits: [] }, detail: "test failed twice" };
      },
      async deploy() {
        deployCalled = true;
        return { status: "deployed", detail: "" };
      },
    };
    const ar = new AutoRepair(async () => EDIT, p, new EventBus());
    const res = await ar.repair(ISSUE);
    expect(res.status).toBe("validation-failed");
    expect(deployCalled).toBe(false); // a fix that can't prove itself never deploys
  });

  it("reports no-fix when the model can't produce edits (and doesn't deploy)", async () => {
    const ar = new AutoRepair(async () => null, provider({}), new EventBus());
    const res = await ar.repair(ISSUE);
    expect(res.status).toBe("no-fix");
  });

  it("surfaces blocked when self-modification is disabled", async () => {
    const p = provider({ apply: "blocked" });
    const ar = new AutoRepair(async () => EDIT, p, new EventBus());
    const res = await ar.repair(ISSUE);
    expect(res.status).toBe("blocked");
  });

  it("caps attempts per issue so an unfixable regression isn't retried forever", async () => {
    const p = provider({ apply: "reverted" });
    const ar = new AutoRepair(async () => EDIT, p, new EventBus(), { maxAttemptsPerIssue: 2 });
    expect((await ar.repair(ISSUE)).status).toBe("validation-failed");
    expect((await ar.repair(ISSUE)).status).toBe("validation-failed");
    expect((await ar.repair(ISSUE)).status).toBe("gave-up"); // 3rd time: stop
  });

  it("a proposer that throws is handled as no-fix, never crashes", async () => {
    const ar = new AutoRepair(async () => { throw new Error("model down"); }, provider({}), new EventBus());
    const res = await ar.repair(ISSUE);
    expect(res.status).toBe("no-fix");
  });

  it("records fixes in regression memory and flags recurrence", async () => {
    const { RegressionMemory } = await import("../src/forge/RegressionMemory.js");
    const reg = new RegressionMemory();
    let t = 1000;
    const p = provider({ apply: "applied", deploy: "deployed" });
    const ar = new AutoRepair(async () => EDIT, p, new EventBus(), {}, reg, () => t);
    const first = await ar.repair(ISSUE);
    expect(first.status).toBe("deployed");
    expect(first.recurring).toBe(false); // first time
    expect(reg.list().length).toBe(1);
    t = 2000;
    const second = await ar.repair(ISSUE);
    expect(second.recurring).toBe(true); // same signature fixed again
    expect(reg.list()[0]!.count).toBe(2);
  });

  it("emits start and done events", async () => {
    const events = new EventBus();
    const seen: string[] = [];
    events.onAny((e) => seen.push(e.type));
    const ar = new AutoRepair(async () => EDIT, provider({}), events);
    await ar.repair(ISSUE);
    expect(seen).toContain("AUTO_REPAIR_STARTED");
    expect(seen).toContain("AUTO_REPAIR_DONE");
  });
});
