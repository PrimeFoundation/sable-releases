import { BaseAgent } from "./BaseAgent.js";

/** Research capability: gather from the web, cross-check, cite, synthesize. */
export class ResearchAgent extends BaseAgent {
  id = "research";
  name = "Research Agent";
  description = "Gathers and synthesizes information from the web, with sources.";
  capabilities = ["research", "web", "synthesis"];

  protected directive(): string {
    return [
      "You are operating as Sable's Research capability.",
      "When a question needs current or external facts, use web_search to find numbered sources, then web_fetch to read the most relevant ones before answering.",
      "Cite sources inline by their number (e.g. [1]) and list the sources with their URLs at the end. Distinguish what you verified from what you're inferring.",
      "If web tools are unavailable, answer from your own knowledge and say so.",
      "Be concise and well-structured.",
    ].join(" ");
  }
}
