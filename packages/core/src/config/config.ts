import type { ProviderId, SableConfig } from "@sable/shared";

export const DEFAULT_CONFIG: SableConfig = {
  name: "Sable",
  creator: "Marcus Tarrell Stokes Jr",
  // Owner admin key. Override via SABLE_ADMIN_KEY or config; change from default.
  adminKey: "sable-override",
  provider: "mock",
  model: "sable-demo-1",
  memory: { persist: true, maxWorkingMessages: 40 },
  voice: { enabled: false },
  theme: "sable-dark",
  autonomy: "assisted",
  providers: {},
};

/**
 * Builds an effective config from defaults + overrides. Secrets are passed in
 * at runtime (e.g. from environment) and are never baked into defaults or
 * written back to disk by core.
 */
export function resolveConfig(
  overrides: Partial<SableConfig> = {},
  env: Record<string, string | undefined> = {},
): SableConfig {
  const provider = (env.SABLE_PROVIDER as ProviderId) ?? overrides.provider ?? DEFAULT_CONFIG.provider;
  const config: SableConfig = {
    ...DEFAULT_CONFIG,
    ...overrides,
    provider,
    memory: { ...DEFAULT_CONFIG.memory, ...overrides.memory },
    voice: { ...DEFAULT_CONFIG.voice, ...overrides.voice },
    providers: { ...DEFAULT_CONFIG.providers, ...overrides.providers },
  };

  if (env.SABLE_MODEL_ENDPOINT) config.endpoint = env.SABLE_MODEL_ENDPOINT;
  if (env.SABLE_AUTONOMY) config.autonomy = env.SABLE_AUTONOMY as SableConfig["autonomy"];
  if (env.SABLE_ADMIN_KEY) config.adminKey = env.SABLE_ADMIN_KEY;

  // Inject secrets from env into the per-provider slots, without persisting.
  config.providers = {
    ...config.providers,
    openai: { ...config.providers.openai, apiKey: env.SABLE_OPENAI_API_KEY || config.providers.openai?.apiKey },
    anthropic: {
      ...config.providers.anthropic,
      apiKey: env.SABLE_ANTHROPIC_API_KEY || config.providers.anthropic?.apiKey,
    },
  };

  return config;
}
