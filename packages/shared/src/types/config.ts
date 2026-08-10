export type ProviderId = "mock" | "ollama" | "openai" | "anthropic" | "local";
export type AutonomyLevel = "assisted" | "supervised" | "autonomous";

export interface ProviderConfig {
  /** Secrets are injected at runtime and never persisted to disk by core. */
  apiKey?: string;
  endpoint?: string;
  model?: string;
}

export interface SableConfig {
  name: string;
  /** Sable's creator — a permanent identity fact woven into the persona. */
  creator: string;
  /** Secret key gating owner-only admin commands (e.g. forgetting memory). */
  adminKey: string;
  provider: ProviderId;
  model: string;
  endpoint?: string;
  memory: {
    persist: boolean;
    maxWorkingMessages: number;
  };
  voice: {
    enabled: boolean;
  };
  theme: "sable-dark";
  autonomy: AutonomyLevel;
  /** Per-provider credentials, kept out of any serialized/committed config. */
  providers: Partial<Record<ProviderId, ProviderConfig>>;
}
