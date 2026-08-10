import { BaseAgent } from "./BaseAgent.js";

/** Coding capability: precise, correct code with brief, useful explanation. */
export class CodingAgent extends BaseAgent {
  id = "coding";
  name = "Coding Agent";
  description = "Reads, writes, and explains code with precision.";
  capabilities = ["coding", "debugging", "explanation"];

  protected directive(): string {
    return [
      "You are operating as Sable's Coding capability.",
      "Produce correct, idiomatic, well-structured code. Prefer clarity over cleverness.",
      "Explain briefly what the code does and any assumptions. Point out edge cases and risks.",
      "Use calculate for arithmetic. When you lack file access, ask for the relevant code rather than guessing.",
    ].join(" ");
  }
}
