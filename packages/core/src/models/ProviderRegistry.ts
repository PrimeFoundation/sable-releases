import type { ProviderId } from "@sable/shared";
import type { ModelProvider } from "./ModelProvider.js";
import { MockProvider } from "./providers/MockProvider.js";
import { OllamaProvider } from "./providers/OllamaProvider.js";
import { OpenAIProvider } from "./providers/OpenAIProvider.js";
import { AnthropicProvider } from "./providers/AnthropicProvider.js";
import { LocalModelProvider } from "./providers/LocalModelProvider.js";

/**
 * Holds every known provider and tracks which one is active. Sable Core asks
 * the registry for "the active provider" and never names a vendor itself.
 */
export class ProviderRegistry {
  private readonly providers = new Map<string, ModelProvider>();
  private activeId: string;

  constructor() {
    this.register(new MockProvider());
    this.register(new OllamaProvider());
    this.register(new OpenAIProvider());
    this.register(new AnthropicProvider());
    this.register(new LocalModelProvider());
    this.activeId = "mock";
  }

  register(provider: ModelProvider): void {
    this.providers.set(provider.info.id, provider);
  }

  get(id: string): ModelProvider | undefined {
    return this.providers.get(id);
  }

  list(): ModelProvider[] {
    return [...this.providers.values()];
  }

  active(): ModelProvider {
    const p = this.providers.get(this.activeId);
    if (!p) throw new Error(`Active provider "${this.activeId}" is not registered`);
    return p;
  }

  /** Switch providers by id. Returns the newly-active provider. */
  setActive(id: ProviderId): ModelProvider {
    if (!this.providers.has(id)) throw new Error(`Unknown provider "${id}"`);
    this.activeId = id;
    return this.active();
  }
}
