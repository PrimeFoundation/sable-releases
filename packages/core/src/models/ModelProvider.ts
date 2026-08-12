import type {
  ModelProviderInfo,
  ModelRequest,
  ModelResponse,
  ModelResponseChunk,
  ProviderConfig,
  ProviderStatus,
} from "@sable/shared";

export interface RequestContext {
  traceId?: string;
  signal?: AbortSignal;
}

/**
 * The seam between Sable and any intelligence. Sable Core depends ONLY on this
 * interface — never on OpenAI, Anthropic, or a local runtime directly. Swapping
 * providers is a configuration change, not a rewrite.
 */
export interface ModelProvider {
  readonly info: ModelProviderInfo;

  /** Apply credentials/endpoint at runtime. Never persists secrets. */
  configure(config: ProviderConfig): void;

  /** Whether the provider can currently serve requests. */
  isReady(): boolean;

  status(): ProviderStatus;

  complete(req: ModelRequest, ctx?: RequestContext): Promise<ModelResponse>;

  /** Optional token streaming; orchestrator falls back to complete() if absent. */
  stream?(req: ModelRequest, ctx?: RequestContext): AsyncIterable<ModelResponseChunk>;

  /**
   * Optional cognitive-tier routing: the model name this provider would use for a "light"
   * (fast/simple) vs "strong" (deep/complex) turn — used by the Orchestrator to route by
   * request complexity. Returns undefined when the provider doesn't distinguish tiers (the
   * turn then uses the configured model). Names come from the provider so nothing is
   * hard-coded elsewhere.
   */
  preferredModel?(tier: "light" | "strong"): string | undefined;
  /** An installed vision-capable model id, if the provider has one (for image turns). */
  visionModel?(): string | undefined;
}

/** Thrown when a provider is selected but not yet usable (e.g. missing key). */
export class ProviderNotReadyError extends Error {
  constructor(providerId: string, detail: string) {
    super(`Provider "${providerId}" is not ready: ${detail}`);
    this.name = "ProviderNotReadyError";
  }
}
