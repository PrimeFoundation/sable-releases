import type { ModelRequest, ToolActivity } from "@sable/shared";
import type { ModelProvider } from "../models/ModelProvider.js";
import type { ToolRegistry } from "../tools/ToolRegistry.js";
import type { EventBus } from "../events/EventBus.js";
import type { Logger } from "../logging/Logger.js";

export interface AgentInput {
  request: ModelRequest;
  userText: string;
  traceId?: string;
  signal?: AbortSignal;
  /** Called for each token as it streams, when the provider supports streaming. */
  onDelta?: (delta: string) => void;
}

export interface AgentResult {
  content: string;
  provider: string;
  model: string;
  toolActivity: ToolActivity[];
}

/** Services an agent may use. It never constructs providers or tools itself. */
export interface AgentServices {
  provider: ModelProvider;
  tools: ToolRegistry;
  events: EventBus;
  logger: Logger;
}

/**
 * An Agent is a capability profile over the same intelligence — not a separate
 * chatbot. v0.1 ships one (General). Research/Coding/Computer agents slot in
 * later behind this identical contract.
 */
export interface Agent {
  id: string;
  name: string;
  description: string;
  capabilities: string[];
  handle(input: AgentInput, services: AgentServices): Promise<AgentResult>;
}
