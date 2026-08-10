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
import { MemorySystem } from "./memory/MemorySystem.js";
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
  private readonly orchestrator: Orchestrator;
  private readonly startedAt = now();
  private lastState: ConnectionState | null = null;

  constructor(options: SableCoreOptions = {}) {
    this.logger = new Logger(options.logSinks);
    this.config = resolveConfig(options.config, options.env ?? {});

    this.permissions = new PermissionManager(this.events, options.permissionBroker);
    this.memory = new MemorySystem(options.storage ?? new MemoryStorageAdapter());
    this.tools = new ToolRegistry(this.events, this.permissions);
    this.context = new ContextManager(this.memory, this.config.memory.maxWorkingMessages);
    this.tasks = new TaskManager(this.events);

    // Register the built-in tool and agent.
    this.tools.register(new SystemStatusTool(() => this.statusSnapshot() as unknown as Record<string, unknown>));
    this.agents.register(new GeneralAgent(), true);

    // Apply configured provider + any injected credentials.
    this.applyProviderConfig();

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
    this.refreshState();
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
    return reply;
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
      memory: { ready: true, conversations: stats.conversations, messages: stats.messages },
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
      memory: { ready: true, conversations: 0, messages: 0 },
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
    const cfg = this.config.providers[this.config.provider] ?? {};
    active.configure({ model: this.config.model, endpoint: this.config.endpoint, ...cfg });
  }

  private refreshState(): void {
    const state = this.deriveState();
    if (state !== this.lastState) {
      this.lastState = state;
      this.events.emit("STATE_CHANGED", { state });
    }
  }
}
