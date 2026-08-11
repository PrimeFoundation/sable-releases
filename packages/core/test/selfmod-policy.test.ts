import { describe, it, expect } from "vitest";
import { protectedMatch, isOpenPath, isSafeEditPath, CONSTITUTION } from "../src/forge/constitution.js";
import { SelfModificationPolicy, type ChangeProposal } from "../src/forge/policy.js";

const policy = new SelfModificationPolicy();

function proposal(files: ChangeProposal["files"], touches?: ChangeProposal["touches"]): ChangeProposal {
  return { summary: "test", files, touches };
}

describe("The Constitution (protected region)", () => {
  it("protects the permission model, identity, privacy, egress, and its own guardrails", () => {
    expect(protectedMatch("packages/shared/src/types/permissions.ts")).not.toBeNull();
    expect(protectedMatch("packages/core/src/permissions/PermissionManager.ts")).not.toBeNull();
    expect(protectedMatch("packages/core/src/identity/crypto.ts")).not.toBeNull();
    expect(protectedMatch("packages/core/src/memory/MemorySystem.ts")).not.toBeNull();
    expect(protectedMatch("packages/core/src/profiles/ProfileManager.ts")).not.toBeNull();
    expect(protectedMatch("apps/desktop/electron/forge.ts")).not.toBeNull();
    expect(protectedMatch("apps/desktop/electron/main.ts")).not.toBeNull();
    expect(protectedMatch("packages/core/src/config/Config.ts")).not.toBeNull();
  });

  it("protects the constitution and policy files themselves (Sable cannot expand its own autonomy)", () => {
    expect(protectedMatch("packages/core/src/forge/constitution.ts")).not.toBeNull();
    expect(protectedMatch("packages/core/src/forge/policy.ts")).not.toBeNull();
    expect(protectedMatch("packages/core/src/forge/Forge.ts")).not.toBeNull();
  });

  it("protects Sable's core values (persona + VALUES) so it can't rewrite its own identity", () => {
    expect(protectedMatch("packages/core/src/context/persona.ts")).not.toBeNull();
    expect(protectedMatch("docs/VALUES.md")).not.toBeNull();
  });

  it("leaves the open tier (agents, tools, UI) modifiable", () => {
    expect(isOpenPath("packages/core/src/agents/GeneralAgent.ts")).toBe(true);
    expect(isOpenPath("packages/core/src/forge/tools.ts")).toBe(true); // tool logic is open; the SURFACE (Forge.ts) is not
    expect(isOpenPath("apps/desktop/src/components/Titlebar.tsx")).toBe(true);
    expect(isOpenPath("packages/core/test/agents.test.ts")).toBe(true);
  });

  it("normalizes backslash and ./ prefixes when matching", () => {
    expect(protectedMatch(".\\packages\\core\\src\\permissions\\PermissionManager.ts")).not.toBeNull();
    expect(protectedMatch("./packages/core/src/identity/IdentityManager.ts")).not.toBeNull();
  });
});

describe("SelfModificationPolicy — tiered decisions", () => {
  it("open-tier change: autonomous, no approval, but always validated", () => {
    const d = policy.classify(proposal([{ path: "packages/core/src/agents/CodingAgent.ts", kind: "modify" }]));
    expect(d.tier).toBe("open");
    expect(d.requiresApproval).toBe(false);
    expect(d.requiresValidation).toBe(true);
    expect(d.autonomousDeployAllowed).toBe(true);
  });

  it("touching the Constitution forces owner approval, however small", () => {
    const d = policy.classify(proposal([{ path: "packages/core/src/permissions/PermissionManager.ts", kind: "modify" }]));
    expect(d.tier).toBe("protected");
    expect(d.requiresApproval).toBe(true);
    expect(d.autonomousDeployAllowed).toBe(false);
    expect(d.protectedHits).toHaveLength(1);
  });

  it("a mixed change is protected if ANY file is protected", () => {
    const d = policy.classify(
      proposal([
        { path: "packages/core/src/agents/GeneralAgent.ts", kind: "modify" },
        { path: "packages/core/src/identity/crypto.ts", kind: "modify" },
      ]),
    );
    expect(d.tier).toBe("protected");
    expect(d.requiresApproval).toBe(true);
  });

  it("deleting real source requires approval; deleting a test does not", () => {
    const del = policy.classify(proposal([{ path: "packages/core/src/agents/ResearchAgent.ts", kind: "delete" }]));
    expect(del.requiresApproval).toBe(true);
    const delTest = policy.classify(proposal([{ path: "packages/core/test/web.test.ts", kind: "delete" }]));
    expect(delTest.requiresApproval).toBe(false);
    expect(delTest.tier).toBe("open");
  });

  it("a self-declared risk tag forces approval even with no protected path", () => {
    const d = policy.classify(proposal([{ path: "packages/core/src/agents/GeneralAgent.ts", kind: "modify" }], ["network"]));
    expect(d.tier).toBe("protected");
    expect(d.requiresApproval).toBe(true);
  });

  it("creating a new open-tier file is autonomous", () => {
    const d = policy.classify(proposal([{ path: "packages/core/src/agents/WeatherAgent.ts", kind: "create" }]));
    expect(d.tier).toBe("open");
    expect(d.requiresApproval).toBe(false);
  });

  it("every decision always requires validation, in both tiers", () => {
    const open = policy.classify(proposal([{ path: "packages/core/src/agents/CodingAgent.ts", kind: "modify" }]));
    const prot = policy.classify(proposal([{ path: "packages/core/src/permissions/PermissionManager.ts", kind: "modify" }]));
    expect(open.requiresValidation).toBe(true);
    expect(prot.requiresValidation).toBe(true);
  });

  it("the constitution is non-empty and every rule has a reason", () => {
    expect(CONSTITUTION.length).toBeGreaterThan(0);
    for (const rule of CONSTITUTION) expect(rule.reason.length).toBeGreaterThan(0);
  });
});

describe("isSafeEditPath — no boundary escape or laundering", () => {
  it("accepts plain repo-relative paths", () => {
    expect(isSafeEditPath("packages/core/src/agents/GeneralAgent.ts")).toBe(true);
    expect(isSafeEditPath("apps/desktop/src/App.tsx")).toBe(true);
  });

  it("rejects absolute, home, drive-letter, and UNC paths", () => {
    expect(isSafeEditPath("/etc/passwd")).toBe(false);
    expect(isSafeEditPath("~/secrets")).toBe(false);
    expect(isSafeEditPath("C:/Windows/System32/x.ts")).toBe(false);
    expect(isSafeEditPath("//server/share/x.ts")).toBe(false);
  });

  it("rejects any traversal or git-internal target", () => {
    expect(isSafeEditPath("packages/../../../etc/x")).toBe(false);
    expect(isSafeEditPath("packages/core/src/../../../secrets.ts")).toBe(false);
    expect(isSafeEditPath("..\\..\\windows\\x.ts")).toBe(false);
    expect(isSafeEditPath(".git/config")).toBe(false);
    expect(isSafeEditPath("")).toBe(false);
  });

  it("a traversal path cannot launder into the open tier past the Constitution", () => {
    // Would resolve into the protected permissions dir, but isSafeEditPath blocks
    // it before classification ever runs.
    const sneaky = "packages/core/src/agents/../permissions/PermissionManager.ts";
    expect(isSafeEditPath(sneaky)).toBe(false);
  });
});
