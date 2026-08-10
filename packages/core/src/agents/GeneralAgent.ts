import { BaseAgent } from "./BaseAgent.js";

/** The default capability: general conversation, deciding when to use tools. */
export class GeneralAgent extends BaseAgent {
  id = "general";
  name = "General Agent";
  description = "Handles general conversation and decides when to use tools.";
  capabilities = ["conversation", "tool-use", "system-introspection"];
}
