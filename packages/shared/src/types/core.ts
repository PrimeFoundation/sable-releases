/**
 * Core domain types shared between Sable Core and any UI/shell.
 * These are intentionally framework-agnostic — no Electron, no React, no Node.
 */

export type Role = "user" | "assistant" | "system" | "tool";

/** High-level connection posture of the whole system, surfaced in the UI. */
export type ConnectionState = "demo" | "offline" | "connected";

export interface Message {
  id: string;
  conversationId: string;
  role: Role;
  content: string;
  createdAt: number;
  metadata?: MessageMetadata;
}

export interface MessageMetadata {
  provider?: string;
  model?: string;
  agent?: string;
  latencyMs?: number;
  demo?: boolean;
  error?: boolean;
  /** When error, the classified category (network, provider-not-ready, …). */
  errorCategory?: string;
  toolActivity?: ToolActivity[];
  /** Skills/personas applied to this turn. */
  skills?: string[];
  /** Document sources whose passages grounded this answer (ambient RAG). */
  knowledge?: string[];
}

export interface ToolActivity {
  tool: string;
  status: "started" | "completed" | "failed";
  summary?: string;
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
}

/** Provider-facing message shape (no persistence fields). */
export interface ModelMessage {
  role: Role;
  content: string;
  /** Optional images (raw base64, no data: prefix) for multimodal models. */
  images?: string[];
}

export interface ModelRequest {
  messages: ModelMessage[];
  system?: string;
  temperature?: number;
  maxTokens?: number;
  /** Tool specifications the model may call, if the provider supports it. */
  tools?: ToolSpec[];
  /**
   * Per-turn model override (e.g. route a complex request to a stronger local model). The
   * provider honors it only if that model is actually available, else falls back to its
   * configured model — so routing never breaks a turn.
   */
  model?: string;
  metadata?: Record<string, unknown>;
}

export interface ModelResponse {
  content: string;
  provider: string;
  model: string;
  finishReason: "stop" | "length" | "tool_calls" | "error";
  usage?: { promptTokens?: number; completionTokens?: number };
  toolCalls?: ModelToolCall[];
}

export interface ModelResponseChunk {
  delta: string;
  done?: boolean;
  /** Present on the terminating chunk: the model that produced the stream. */
  model?: string;
}

export interface ModelToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON-schema-ish parameter description for the model. */
  parameters: Record<string, unknown>;
}

export type ProviderStatus = "ready" | "unconfigured" | "error";

export interface ModelProviderInfo {
  id: string;
  label: string;
  requiresApiKey: boolean;
  models: string[];
  /** True for the mock/demo provider so the UI can flag DEMO MODE. */
  demo: boolean;
}

/** Snapshot consumed by the right-hand System Panel. */
export interface SystemStatus {
  core: { online: boolean; state: ConnectionState };
  model: { provider: string; label: string; model: string; status: ProviderStatus; demo: boolean };
  memory: { ready: boolean; conversations: number; messages: number; facts: number };
  tools: { registered: number; active: number };
  agents: { registered: number; active: number };
  system: { ready: boolean; version: string; uptimeMs: number };
}
