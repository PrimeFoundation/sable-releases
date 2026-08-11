/** The canonical set of observable events flowing through Sable. */
export type SableEventType =
  | "USER_MESSAGE"
  | "MODEL_REQUEST"
  | "MODEL_STREAM_START"
  | "MODEL_DELTA"
  | "MODEL_RESPONSE"
  | "TOOL_STARTED"
  | "TOOL_COMPLETED"
  | "TOOL_FAILED"
  | "MEMORY_RETRIEVED"
  | "MEMORY_STORED"
  | "KNOWLEDGE_RETRIEVED"
  | "AGENT_STARTED"
  | "AGENT_COMPLETED"
  | "SKILL_APPLIED"
  | "TASK_CREATED"
  | "TASK_COMPLETED"
  | "PERMISSION_REQUESTED"
  | "PERMISSION_DECIDED"
  // Self-modification lifecycle (the Forge) — always auditable.
  | "SELF_MOD_PROPOSED"
  | "SELF_MOD_APPLIED"
  | "SELF_MOD_REVERTED"
  | "SELF_MOD_REJECTED"
  | "DEPLOY_APPLIED"
  | "DEPLOY_ROLLED_BACK"
  | "DEPLOY_REJECTED"
  // Continuous self-monitoring (the Sentinel).
  | "SENTINEL_STATE"
  | "SENTINEL_CHECK"
  | "SENTINEL_ISSUE"
  | "NOTIFICATION"
  | "AUTO_REPAIR_STARTED"
  | "AUTO_REPAIR_DONE"
  // Aeon — the research intelligence.
  | "RESEARCH_MISSION_CREATED"
  | "RESEARCH_STARTED"
  | "RESEARCH_PROGRESS"
  | "RESEARCH_FINDING"
  | "RESEARCH_PROPOSAL"
  | "RESEARCH_COMPLETED"
  | "RESEARCH_BLOCKED"
  | "STATE_CHANGED"
  | "ERROR";

export interface SableEvent<T = unknown> {
  type: SableEventType;
  timestamp: number;
  /** Correlates events belonging to one user turn. */
  traceId?: string;
  payload: T;
}
