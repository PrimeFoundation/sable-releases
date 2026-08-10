import type { Agent } from "./Agent.js";

export class AgentRegistry {
  private readonly agents = new Map<string, Agent>();
  private defaultId?: string;

  register(agent: Agent, asDefault = false): void {
    this.agents.set(agent.id, agent);
    if (asDefault || !this.defaultId) this.defaultId = agent.id;
  }

  get(id: string): Agent | undefined {
    return this.agents.get(id);
  }

  list(): Agent[] {
    return [...this.agents.values()];
  }

  count(): number {
    return this.agents.size;
  }

  /**
   * Route a turn to the best-fit capability by intent. Falls back to the
   * default (General) agent. A model-based router can replace this later without
   * changing callers.
   */
  select(userText: string): Agent {
    const t = userText.toLowerCase();
    // Self-engineering intent takes priority: questions about Sable's OWN code.
    if (this.agents.has("forge") && FORGE.test(t)) return this.agents.get("forge")!;
    if (this.agents.has("research") && RESEARCH.test(t)) return this.agents.get("research")!;
    if (this.agents.has("coding") && CODING.test(t)) return this.agents.get("coding")!;
    const agent = this.defaultId ? this.agents.get(this.defaultId) : undefined;
    if (!agent) throw new Error("No agents registered");
    return agent;
  }
}

// "your <subsystem>", "how are you built", "your source/architecture/repo", etc.
const FORGE =
  /\byour (own )?(code|source|architecture|repo|repository|memory system|subsystem|module|implementation|tools?|agents?|permission|design)\b|\bhow (are|were) you (built|made|implemented|designed)\b|\binspect yourself\b|\byour codebase\b|\b(systems?|self)[- ]?check\b|\bare you (healthy|ok|broken|working)\b|\bcheck yourself\b|\b(any|detect) bugs?\b|\brun your (tests|checks)\b|\b(fix|repair|debug) yourself\b|\bfix your (own )?\w+/;
const RESEARCH =
  /\b(research|look up|find out|search for|latest|current|news|who is|what happened|price of|compare|sources?)\b/;
const CODING =
  /\b(code|coding|function|method|class|bug|debug|refactor|implement|compile|stack trace|regex|api|typescript|javascript|python|rust|sql)\b/;
