import { describe, it, expect } from "vitest";
import { AgentRegistry } from "../src/agents/AgentRegistry.js";
import { GeneralAgent } from "../src/agents/GeneralAgent.js";
import { ResearchAgent } from "../src/agents/ResearchAgent.js";
import { CodingAgent } from "../src/agents/CodingAgent.js";

function registry() {
  const r = new AgentRegistry();
  r.register(new GeneralAgent(), true);
  r.register(new ResearchAgent());
  r.register(new CodingAgent());
  return r;
}

describe("AgentRegistry routing", () => {
  it("routes research-style requests to the Research agent", () => {
    expect(registry().select("research the latest news on GPUs").id).toBe("research");
    expect(registry().select("look up who is the CEO of Acme").id).toBe("research");
  });

  it("routes coding-style requests to the Coding agent", () => {
    expect(registry().select("write a typescript function to sort").id).toBe("coding");
    expect(registry().select("help me debug this stack trace").id).toBe("coding");
  });

  it("falls back to the General agent", () => {
    expect(registry().select("hello, how are you?").id).toBe("general");
  });

  it("specialized agents carry a capability directive", () => {
    const research = new ResearchAgent();
    const coding = new CodingAgent();
    expect(research.capabilities).toContain("research");
    expect(coding.capabilities).toContain("coding");
  });
});
