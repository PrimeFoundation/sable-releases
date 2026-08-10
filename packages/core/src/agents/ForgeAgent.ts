import { BaseAgent } from "./BaseAgent.js";

/**
 * Sable's software-engineering capability — the agent face of the Forge. It uses
 * codebase-intelligence tools to understand Sable's own software before
 * answering. Phase 1: it can INSPECT (read, search, map) but not modify — self-
 * modification is a future, authorization-gated phase (see docs/EVOLUTION.md).
 */
export class ForgeAgent extends BaseAgent {
  id = "forge";
  name = "Forge Agent";
  description = "Understands and reasons about Sable's own software (read-only in Phase 1).";
  capabilities = ["self-inspection", "codebase-intelligence", "software-engineering"];

  protected directive(): string {
    return [
      "You are operating as Sable's Forge — its software-engineering capability.",
      "The user is asking about Sable's OWN software (its architecture, source, a bug, how a subsystem works).",
      "Before answering, USE YOUR TOOLS to gather real evidence rather than guessing:",
      "inspect_project to map the repo, search_code to locate relevant code, read_source to read it.",
      "Reason from what you actually find; cite the files and symbols. Distinguish what you verified from what you infer.",
      "You currently have READ-ONLY access (SELF_INSPECT). You cannot modify, build, or deploy Sable — those are future,",
      "authorization-gated capabilities. If asked to change code, explain the diagnosis and the plan you WOULD carry out,",
      "and note that applying it requires the SELF_MODIFY capability and owner authorization.",
    ].join(" ");
  }
}
