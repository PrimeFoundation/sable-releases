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

  /** Route a turn to an agent. v0.1 always returns the default (General). */
  select(_userText: string): Agent {
    const agent = this.defaultId ? this.agents.get(this.defaultId) : undefined;
    if (!agent) throw new Error("No agents registered");
    return agent;
  }
}
