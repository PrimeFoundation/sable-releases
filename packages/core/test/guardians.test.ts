import { describe, it, expect } from "vitest";
import crypto from "node:crypto";
import {
  Guardians,
  Capability,
  CapabilityBroker,
  capabilityForStoreKey,
  canTransition,
  assessThreat,
  stateForThreat,
  SecurityStateMachine,
  AuditLog,
} from "../src/index.js";

const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

describe("Guardians — capability broker (deny-by-default, least privilege)", () => {
  it("grants a subsystem only its standing capabilities", () => {
    const b = new CapabilityBroker();
    expect(b.check("aeon", Capability.RESEARCH)).toBe(true);
    expect(b.check("aeon", Capability.VAULT_WRITE)).toBe(true);
    // Aeon must NOT be able to self-modify or reconfigure security.
    expect(b.check("aeon", Capability.SELF_MODIFICATION)).toBe(false);
    expect(b.check("aeon", Capability.SECURITY_CONFIGURATION)).toBe(false);
  });

  it("denies everything to an unattributed (unknown) caller", () => {
    const b = new CapabilityBroker();
    for (const cap of Object.values(Capability)) expect(b.check("unknown", cap)).toBe(false);
  });

  it("only Guardians (and owner) hold SECURITY_CONFIGURATION", () => {
    const b = new CapabilityBroker();
    expect(b.check("guardians", Capability.SECURITY_CONFIGURATION)).toBe(true);
    expect(b.check("owner", Capability.SECURITY_CONFIGURATION)).toBe(true);
    for (const p of ["aeon", "forge", "updater", "tools", "memory", "vault"] as const) {
      expect(b.check(p, Capability.SECURITY_CONFIGURATION)).toBe(false);
    }
  });

  it("temporary grants are single-use and then gone (no privilege accumulation)", () => {
    const b = new CapabilityBroker();
    expect(b.check("forge", Capability.SELF_MODIFICATION)).toBe(false);
    b.grantTemporary("forge", Capability.SELF_MODIFICATION, 1);
    expect(b.check("forge", Capability.SELF_MODIFICATION)).toBe(true); // consumes it
    expect(b.check("forge", Capability.SELF_MODIFICATION)).toBe(false); // spent
  });

  it("revocation drops temporary grants (containment)", () => {
    const b = new CapabilityBroker();
    b.grantTemporary("forge", Capability.SELF_MODIFICATION, 5);
    b.revokeTemporary("forge", Capability.SELF_MODIFICATION);
    expect(b.check("forge", Capability.SELF_MODIFICATION)).toBe(false);
  });

  it("binds durable-store keys to the right capability (closes the store:* gap)", () => {
    expect(capabilityForStoreKey("identity:state", "write")).toBe(Capability.SECURITY_CONFIGURATION);
    expect(capabilityForStoreKey("sable:identity:state", "write")).toBe(Capability.SECURITY_CONFIGURATION);
    expect(capabilityForStoreKey("aeon:snapshot", "write")).toBe(Capability.VAULT_WRITE);
    expect(capabilityForStoreKey("msgs:123", "write")).toBe(Capability.MEMORY_WRITE);
    expect(capabilityForStoreKey("conv:1", "read")).toBe(Capability.MEMORY_READ);
    expect(capabilityForStoreKey("meta:schemaVersion", "write")).toBe(Capability.SYSTEM_CONFIGURATION);
  });
});

describe("Guardians — security state machine", () => {
  it("allows only legal transitions and never snaps LOCKDOWN→NORMAL", () => {
    expect(canTransition("NORMAL", "LOCKDOWN")).toBe(true);
    expect(canTransition("LOCKDOWN", "RECOVERY")).toBe(true);
    expect(canTransition("RECOVERY", "VERIFIED")).toBe(true);
    expect(canTransition("VERIFIED", "NORMAL")).toBe(true);
    // You cannot jump straight back to NORMAL from LOCKDOWN.
    expect(canTransition("LOCKDOWN", "NORMAL")).toBe(false);
    expect(canTransition("CONTAINMENT", "NORMAL")).toBe(false);
  });

  it("refuses an illegal transition (no-op) and keeps state", () => {
    const m = new SecurityStateMachine("LOCKDOWN");
    expect(m.transition("NORMAL", "nope")).toBe(false);
    expect(m.state()).toBe("LOCKDOWN");
    expect(m.transition("RECOVERY", "contained")).toBe(true);
    expect(m.state()).toBe("RECOVERY");
  });

  it("maps correlated threat signals to a deterministic level and target state", () => {
    expect(assessThreat({})).toBe("LOW");
    expect(assessThreat({ unknownProcess: true })).toBe("LOW");
    expect(assessThreat({ unknownProcess: true, unauthorizedFileAccess: true })).toBe("MEDIUM");
    expect(assessThreat({ unknownProcess: true, unauthorizedFileAccess: true, privilegedIpcDenied: true })).toBe("HIGH");
    expect(assessThreat({ integrityFailure: true, activeCodeExecution: true })).toBe("CRITICAL");
    expect(stateForThreat("CRITICAL")).toBe("LOCKDOWN");
    expect(stateForThreat("HIGH")).toBe("CONTAINMENT");
    expect(stateForThreat("MEDIUM")).toBe("SUSPICIOUS");
  });
});

describe("Guardians — tamper-evident audit log", () => {
  it("chains events and verifies intact", () => {
    const log = new AuditLog(sha);
    log.append({ timestamp: 1, severity: "INFO", event: "a", source: "guardians", decision: "OBSERVE" });
    log.append({ timestamp: 2, severity: "HIGH", event: "b", source: "aeon", decision: "DENY" });
    expect(log.intact()).toBe(true);
    expect(log.verify()).toBe(-1);
  });

  it("detects tampering with a middle entry", () => {
    const log = new AuditLog(sha);
    log.append({ timestamp: 1, severity: "INFO", event: "a", source: "guardians", decision: "OBSERVE" });
    log.append({ timestamp: 2, severity: "HIGH", event: "b", source: "aeon", decision: "DENY" });
    log.append({ timestamp: 3, severity: "INFO", event: "c", source: "guardians", decision: "ALLOW" });
    expect(log.intact()).toBe(true);
    // Forge a copy where entry 1's decision is flipped but its (now-stale) hash is
    // kept — exactly what an attacker editing the log in place would produce.
    const events = log.all();
    events[1] = { ...events[1]!, decision: "ALLOW" };
    const reseeded = new AuditLog(sha, events);
    expect(reseeded.intact()).toBe(false);
    expect(reseeded.verify()).toBe(1); // first broken link is at index 1
  });
});

describe("Guardians — decision pipeline (fail-closed)", () => {
  it("ALLOWs a capable principal in NORMAL state", () => {
    const g = new Guardians({ hash: sha });
    const v = g.decide({ principal: "aeon", capability: Capability.RESEARCH, category: "research", timestamp: 1 });
    expect(v.decision).toBe("ALLOW");
  });

  it("DENIES a principal lacking the capability", () => {
    const g = new Guardians({ hash: sha });
    const v = g.decide({ principal: "aeon", capability: Capability.SELF_MODIFICATION, category: "selfMod", timestamp: 1 });
    expect(v.decision).toBe("DENY");
  });

  it("LOCKDOWN clamps autonomous categories to REQUIRE_APPROVAL for non-owner", () => {
    const g = new Guardians({ hash: sha, initialState: "NORMAL" });
    g.setState("LOCKDOWN", "incident");
    const research = g.decide({ principal: "aeon", capability: Capability.RESEARCH, category: "research", timestamp: 2 });
    expect(research.decision).toBe("REQUIRE_APPROVAL");
    // Reads are always permitted even in lockdown.
    const read = g.decide({ principal: "aeon", capability: Capability.MEMORY_READ, category: "read", timestamp: 3 });
    expect(read.decision).toBe("ALLOW");
  });

  it("a temporary self-mod grant lets exactly one operation through, then denies", () => {
    const g = new Guardians({ hash: sha });
    g.broker.grantTemporary("forge", Capability.SELF_MODIFICATION, 1);
    const first = g.decide({ principal: "forge", capability: Capability.SELF_MODIFICATION, category: "selfMod", timestamp: 1 });
    expect(first.decision).toBe("ALLOW");
    const second = g.decide({ principal: "forge", capability: Capability.SELF_MODIFICATION, category: "selfMod", timestamp: 2 });
    expect(second.decision).toBe("DENY");
  });

  it("audits every decision and the chain stays intact", () => {
    const g = new Guardians({ hash: sha });
    g.decide({ principal: "aeon", capability: Capability.RESEARCH, category: "research", timestamp: 1 });
    g.decide({ principal: "unknown", capability: Capability.VAULT_WRITE, category: "protectedWrite", timestamp: 2 });
    g.setState("CONTAINMENT", "suspicious");
    expect(g.recentAudit().length).toBeGreaterThanOrEqual(3);
    expect(g.auditIntact()).toBe(true);
  });

  it("no non-owner principal can obtain SECURITY_CONFIGURATION via decide()", () => {
    const g = new Guardians({ hash: sha });
    for (const p of ["aeon", "forge", "updater", "tools"] as const) {
      const v = g.decide({ principal: p, capability: Capability.SECURITY_CONFIGURATION, category: "store", target: "identity:state", timestamp: 1 });
      expect(v.decision).toBe("DENY");
    }
  });
});
