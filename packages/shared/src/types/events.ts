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
  | "AGENT_STARTED"
  | "AGENT_COMPLETED"
  | "SKILL_APPLIED"
  | "TASK_CREATED"
  | "TASK_COMPLETED"
  | "PERMISSION_REQUESTED"
  | "PERMISSION_DECIDED"
  | "STATE_CHANGED"
  | "ERROR";

export interface SableEvent<T = unknown> {
  type: SableEventType;
  timestamp: number;
  /** Correlates events belonging to one user turn. */
  traceId?: string;
  payload: T;
}
