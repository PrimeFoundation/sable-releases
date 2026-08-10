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
  // NOTE: creator/owner identity is deliberately NOT here. It is established at
  // first-run via the initialization ceremony and lives in the encrypted
  // identity store — never hard-coded, never in config, never in Git.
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
