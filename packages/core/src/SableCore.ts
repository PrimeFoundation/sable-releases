import type {
  Conversation,
  Message,
  ProviderConfig,
  ProviderId,
  SableConfig,
  SystemStatus,
  ConnectionState,
} from "@sable/shared";
import { now } from "@sable/shared";

import { EventBus } from "./events/EventBus.js";
import { Logger } from "./logging/Logger.js";
import { resolveConfig } from "./config/config.js";
import { PermissionManager, type PermissionBroker } from "./permissions/PermissionManager.js";
import { ProviderRegistry } from "./models/ProviderRegistry.js";
import { OllamaProvider } from "./models/providers/OllamaProvider.js";
import { MemorySystem } from "./memory/MemorySystem.js";
import { MemoryReflector } from "./memory/MemoryReflector.js";
import { MemoryStorageAdapter, type StorageAdapter } from "./infrastructure/storage/StorageAdapter.js";
import { ToolRegistry } from "./tools/ToolRegistry.js";
import { SystemStatusTool } from "./tools/SystemStatusTool.js";
import { AgentRegistry } from "./agents/AgentRegistry.js";
import { GeneralAgent } from "./agents/GeneralAgent.js";
import { ContextManager } from "./context/ContextManager.js";
import { TaskManager } from "./tasks/TaskManager.js";
import { Orchestrator } from "./orchestrator/Orchestrator.js";

export const SABLE_VERSION = "0.1.0";

export interface SableCoreOptions {
  storage?: StorageAdapter;
  config?: Partial<SableConfig>;
  env?: Record<string, string | undefined>;
  permissionBroker?: PermissionBroker;
  logSinks?: ConstructorParameters<typeof Logger>[0];
  /** Probe for a local Ollama brain on init and adopt it. Default true. */
  autoDetectProvider?: boolean;
  /** Run the background memory-reflection loop after each turn. Default true. */
  learn?: boolean;
}

/**
 * The single composition root. It owns every subsystem and exposes the small,
 * stable surface a UI needs. A shell (Electron today, Tauri tomorrow) talks
 * only to this — never to the subsystems directly.
 */
export class SableCore {
  readonly events = new EventBus();
  readonly logger: Logger;
  readonly config: SableConfig;

  private readonly permissions: PermissionManager;
  private readonly providers = new ProviderRegistry();
  private readonly memory: MemorySystem;
  private readonly tools: ToolRegistry;
  private readonly agents = new AgentRegistry();
  private readonly context: ContextManager;
  private readonly tasks: TaskManager;
  private readonly reflector: MemoryReflector;
  private readonly orchestrator: Orchestrator;
  private readonly learnEnabled: boolean;
  private readonly startedAt = now();
  private lastState: ConnectionState | null = null;
  private readonly autoDetect: boolean;

  constructor(options: SableCoreOptions = {}) {
    this.logger = new Logger(options.logSinks);
    this.autoDetect = options.autoDetectProvider ?? true;
    this.learnEnabled = options.learn ?? true;
    this.config = resolveConfig(options.config, options.env ?? {});

    this.permissions = new PermissionManager(this.events, options.permissionBroker);
    this.memory = new MemorySystem(options.storage ?? new MemoryStorageAdapter());
    this.tools = new ToolRegistry(this.events, this.permissions);
    this.context = new ContextManager(
      this.memory,
      this.config.memory.maxWorkingMessages,
      this.config.creator,
    );
    this.tasks = new TaskManager(this.events);

    // Register the built-in tool and agent.
    this.tools.register(new SystemStatusTool(() => this.statusSnapshot() as unknown as Record<string, unknown>));
    this.agents.register(new GeneralAgent(), true);

    // Apply configured provider + any injected credentials.
    this.applyProviderConfig();

    this.reflector = new MemoryReflector(
      () => this.providers.active(),
      this.memory,
      this.events,
      this.logger,
    );

    this.orchestrator = new Orchestrator({
      events: this.events,
      logger: this.logger,
      memory: this.memory,
      context: this.context,
      agents: this.agents,
      providers: this.providers,
      tools: this.tools,
      tasks: this.tasks,
    });
  }

  async init(): Promise<void> {
    this.logger.info("sable.startup", { version: SABLE_VERSION, provider: this.config.provider });
    await this.autodetectProvider();
    this.refreshState();
  }

  /**
   * Give Sable the best available brain without bothering the user: if the
   * caller hasn't pinned a provider and a local Ollama model is up, adopt it.
   * Falls back silently to the mock when nothing real is reachable.
   */
  private async autodetectProvider(): Promise<void> {
    if (!this.autoDetect) return;
    if (this.config.provider !== "mock") return; // respect an explicit choice
    const ollama = this.providers.get("ollama");
    if (!(ollama instanceof OllamaProvider)) return;
    ollama.configure({ endpoint: this.config.providers.ollama?.endpoint, model: this.config.providers.ollama?.model });
    const health = await ollama.checkHealth();
    if (health.up && health.hasModel) {
      this.setProvider("ollama");
      this.logger.info("sable.autoselect", { provider: "ollama", model: ollama.activeModel });
    } else {
      this.logger.info("sable.autoselect_skipped", { ollamaUp: health.up, hasModel: health.hasModel });
    }
  }

  /** Probe the active provider's health (used by the UI to confirm CONNECTED). */
  async checkProviderHealth(): Promise<boolean> {
    const active = this.providers.active();
    if (active instanceof OllamaProvider) {
      const h = await active.checkHealth();
      this.refreshState();
      return h.up && h.hasModel;
    }
    return active.isReady();
  }

  shutdown(): void {
    this.logger.info("sable.shutdown", {});
  }

  // --- Conversations ---
  createConversation(): Promise<Conversation> {
    return this.memory.create();
  }
  listConversations(): Promise<Conversation[]> {
    return this.memory.list();
  }
  getMessages(conversationId: string): Promise<Message[]> {
    return this.memory.messages(conversationId);
  }
  renameConversation(id: string, title: string): Promise<void> {
    return this.memory.rename(id, title);
  }
  deleteConversation(id: string): Promise<void> {
    return this.memory.delete(id);
  }

  /** Send a user message and get Sable's reply. Never throws to the caller. */
  async sendMessage(conversationId: string, text: string, signal?: AbortSignal): Promise<Message> {
    const reply = await this.orchestrator.runTurn(conversationId, text, signal);
    this.refreshState();
    // Learn from the exchange without making the user wait for it.
    if (this.learnEnabled && !reply.metadata?.error) {
      void this.reflector.reflect(text, reply.content, reply.id).catch(() => {});
    }
    return reply;
  }

  /** Everything Sable has learned about the user (most recent first). */
  listMemories(limit?: number): Promise<string[]> {
    return this.memory.listFacts(limit);
  }

  /** Correct Sable's memory — forget one fact, or wipe all learned facts. */
  async forgetMemory(text: string): Promise<boolean> {
    const removed = await this.memory.forgetFact(text);
    if (removed) this.logger.info("memory.forgot", {});
    return removed;
  }

  async clearMemories(): Promise<void> {
    await this.memory.clearFacts();
    this.logger.info("memory.cleared", {});
  }

  // --- Providers / config ---
  setProvider(id: ProviderId): void {
    this.providers.setActive(id);
    this.config.provider = id;
    this.applyProviderConfig();
    this.logger.info("sable.provider_changed", { provider: id });
    this.refreshState();
  }

  configureProvider(id: ProviderId, config: ProviderConfig): void {
    this.config.providers[id] = { ...this.config.providers[id], ...config };
    this.providers.get(id)?.configure(config);
    this.refreshState();
  }

  setPermissionBroker(broker: PermissionBroker): void {
    this.permissions.setBroker(broker);
  }

  getConfig(): SableConfig {
    return this.config;
  }

  // --- Telemetry ---
  async systemStatus(): Promise<SystemStatus> {
    const stats = await this.memory.stats();
    const snap = this.statusSnapshot();
    return {
      ...snap,
      memory: {
        ready: true,
        conversations: stats.conversations,
        messages: stats.messages,
        facts: stats.facts,
      },
    };
  }

  private statusSnapshot(): SystemStatus {
    const provider = this.providers.active();
    const state = this.deriveState();
    return {
      core: { online: true, state },
      model: {
        provider: provider.info.id,
        label: provider.info.label,
        model: this.config.model,
        status: provider.status(),
        demo: provider.info.demo,
      },
      memory: { ready: true, conversations: 0, messages: 0, facts: 0 },
      tools: { registered: this.tools.count(), active: this.tools.activeCount() },
      agents: { registered: this.agents.count(), active: 0 },
      system: { ready: true, version: SABLE_VERSION, uptimeMs: now() - this.startedAt },
    };
  }

  private deriveState(): ConnectionState {
    const provider = this.providers.active();
    if (provider.info.demo) return "demo";
    return provider.isReady() ? "connected" : "offline";
  }

  private applyProviderConfig(): void {
    this.providers.setActive(this.config.provider);
    const active = this.providers.active();
    const perProvider = this.config.providers[this.config.provider] ?? {};

    // Choose a model valid for this provider: an explicit per-provider model,
    // else the provider's own default (the global config.model only applies to
    // the mock provider, whose demo model is meaningless elsewhere).
    const model =
      perProvider.model ??
      (this.config.provider === "mock" ? this.config.model : active.info.models[0] ?? this.config.model);
    this.config.model = model;

    const cfg: ProviderConfig = { model };
    const endpoint = perProvider.endpoint ?? this.config.endpoint;
    if (endpoint) cfg.endpoint = endpoint;
    if (perProvider.apiKey) cfg.apiKey = perProvider.apiKey;
    active.configure(cfg);
  }

  private refreshState(): void {
    const state = this.deriveState();
    if (state !== this.lastState) {
      this.lastState = state;
      this.events.emit("STATE_CHANGED", { state });
    }
  }
}
