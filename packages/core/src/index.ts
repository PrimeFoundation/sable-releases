// Public surface of Sable Core. Shells import from here only.
export * from "@sable/shared";

export { SableCore, SABLE_VERSION } from "./SableCore.js";
export type { SableCoreOptions, SableBackup } from "./SableCore.js";
export { runMigrations, SCHEMA_VERSION, SCHEMA_VERSION_KEY, MIGRATIONS } from "./infrastructure/storage/migrations.js";
export type { Migration, MigrationResult } from "./infrastructure/storage/migrations.js";

// Guardians — the deterministic security core (see docs/GUARDIANS.md).
export { Guardians } from "./guardians/Guardians.js";
export type { PrivilegedRequest, Verdict, OpCategory } from "./guardians/Guardians.js";
export { Capability, CapabilityBroker, BASE_GRANTS, capabilityForStoreKey } from "./guardians/capabilities.js";
export type { Principal } from "./guardians/capabilities.js";
export {
  SecurityStateMachine,
  STATE_POLICY,
  canTransition,
  assessThreat,
  stateForThreat,
} from "./guardians/state.js";
export type { SecurityState, StatePolicy, ThreatLevel, ThreatSignals } from "./guardians/state.js";
export { AuditLog } from "./guardians/audit.js";
export type { AuditEvent, AuditEventInput, AuditDecision, AuditSeverity, HashFn } from "./guardians/audit.js";

export { EventBus } from "./events/EventBus.js";
export type { EventHandler } from "./events/EventBus.js";
export { Logger, ConsoleSink } from "./logging/Logger.js";
export type { LogEntry, LogLevel, LogSink } from "./logging/Logger.js";

export { resolveConfig, DEFAULT_CONFIG } from "./config/config.js";

export {
  PermissionManager,
  DenyByDefaultBroker,
  DEFAULT_POLICY,
} from "./permissions/PermissionManager.js";
export type { PermissionBroker, PermissionPolicy } from "./permissions/PermissionManager.js";

export { ProviderRegistry } from "./models/ProviderRegistry.js";
export { ProviderNotReadyError } from "./models/ModelProvider.js";
export type { ModelProvider, RequestContext } from "./models/ModelProvider.js";
export { MockProvider } from "./models/providers/MockProvider.js";
export { OllamaProvider } from "./models/providers/OllamaProvider.js";
export { OpenAIProvider } from "./models/providers/OpenAIProvider.js";
export { AnthropicProvider } from "./models/providers/AnthropicProvider.js";
export { LocalModelProvider } from "./models/providers/LocalModelProvider.js";

export { MemorySystem, MEMORY_CATEGORIES } from "./memory/MemorySystem.js";
export type {
  WorkingMemory,
  ConversationMemory,
  LongTermMemory,
  PreferenceStore,
  MemoryEntry,
  MemoryCategory,
  MemorySource,
  MemoryQuery,
  ConversationHit,
  Visibility,
} from "./memory/MemorySystem.js";
export { MemoryReflector, parseEntries, classifyVisibility } from "./memory/MemoryReflector.js";
export { ProfileManager, OWNER_PROFILE_ID } from "./profiles/ProfileManager.js";
export type { Profile } from "./profiles/ProfileManager.js";
export type { ActiveProfileInfo } from "./context/ContextManager.js";
export { parseAdminCommand, ADMIN_PREFIX } from "./admin/AdminCommands.js";
export type { AdminCommand } from "./admin/AdminCommands.js";

export { IdentityManager, Role, OwnerAuthError } from "./identity/IdentityManager.js";
export type {
  IdentitySummary,
  InitializeInput,
  CreatorRecord,
  OwnerRecord,
  DeviceRecord,
} from "./identity/IdentityManager.js";
export {
  MemoryStorageAdapter,
} from "./infrastructure/storage/StorageAdapter.js";
export type { StorageAdapter } from "./infrastructure/storage/StorageAdapter.js";
export { withRetry, withFallback } from "./infrastructure/retry.js";
export type { RetryOptions } from "./infrastructure/retry.js";
export { Metrics } from "./infrastructure/Metrics.js";
export type { MetricsSnapshot } from "./infrastructure/Metrics.js";
export { estimateTokens, fitToBudget } from "./context/budget.js";
export { classifyError } from "./infrastructure/errors.js";
export type { ClassifiedError, ErrorCategory } from "./infrastructure/errors.js";
export { conversationToMarkdown, buildDataExport } from "./infrastructure/export.js";
export type { DataExport } from "./infrastructure/export.js";
export { splitBlocks, inlineSpans } from "./infrastructure/markdown.js";
export type { MdBlock, MdSpan } from "./infrastructure/markdown.js";
export { filterCommands } from "./infrastructure/commandFilter.js";
export type { Command } from "./infrastructure/commandFilter.js";
export { Scheduler, computeNextRun } from "./tasks/Scheduler.js";
export type { Schedule, ScheduledTask, NotifyPolicy, RunRecord } from "./tasks/Scheduler.js";
export { ScheduleTaskTool } from "./tasks/schedulerTool.js";
export { TriggerRegistry, isTriggerable, TRIGGERABLE_EVENTS } from "./tasks/TriggerRegistry.js";
export type { Trigger, TriggerableEvent } from "./tasks/TriggerRegistry.js";
export { CreateTriggerTool } from "./tasks/triggerTool.js";

// The embedding engine — semantic search behind memory recall and RAG.
export { cosineSimilarity } from "./embeddings/EmbeddingProvider.js";
export type { EmbeddingProvider } from "./embeddings/EmbeddingProvider.js";
export { LexicalReranker } from "./embeddings/Reranker.js";
export type { Reranker } from "./embeddings/Reranker.js";
export { VectorStore } from "./embeddings/VectorStore.js";
export type { StoredVector, VectorHit } from "./embeddings/VectorStore.js";
export { SemanticIndex } from "./embeddings/SemanticIndex.js";
export { OllamaEmbeddingProvider } from "./embeddings/OllamaEmbeddingProvider.js";
export type { OllamaEmbeddingOptions, FetchLike } from "./embeddings/OllamaEmbeddingProvider.js";

// RAG — ground answers in the user's own documents (same engine, doc payloads).
export { chunkText } from "./rag/chunk.js";
export type { Chunk, ChunkOptions } from "./rag/chunk.js";
export { KnowledgeBase } from "./rag/KnowledgeBase.js";
export type { ChunkRef, Passage } from "./rag/KnowledgeBase.js";
export { SearchKnowledgeTool } from "./rag/tools.js";

// Aeon — the brother research intelligence (see docs/AEON.md).
export { Aeon } from "./research/Aeon.js";
export type { AeonOptions, AeonSnapshot, DispatchInput, Understanding, Hypothesis, Insight, Focus } from "./research/Aeon.js";
export { KnowledgeVault, SOURCE_QUALITY, epistemicFor, isStale, FRESHNESS_HORIZON_MS } from "./research/KnowledgeVault.js";
export type {
  Source,
  SourceType,
  Claim,
  Contradiction,
  Relationship,
  RelationKind,
  BeliefTier,
  Epistemic,
  FreshnessClass,
  VaultHit,
  VaultSnapshot,
} from "./research/KnowledgeVault.js";
export { MissionQueue } from "./research/MissionQueue.js";
export { defaultBudget, defaultEvidence } from "./research/Mission.js";
export type { ResearchMission, MissionStatus, MissionOrigin, MissionDepth, ResearchBudget } from "./research/Mission.js";
export { ResearchRunner, parseSynthesis, classifySource } from "./research/ResearchRunner.js";
export { classifyMethod, methodConfig, preferSources } from "./research/method.js";
export type { ResearchMethod, MethodConfig } from "./research/method.js";
export type { ResearchNet, ResearchModel, RunnerServices, RunResult } from "./research/ResearchRunner.js";
export type { ResearchReport } from "./research/ResearchReport.js";
export { DispatchResearchTool, QueryKnowledgeVaultTool, ProposeImprovementTool } from "./research/tools.js";
export type { ImprovementProposal } from "./research/proposal.js";
export { ResearchScheduler } from "./research/ResearchScheduler.js";
export type { ResearchSchedulerOptions, ResearchSchedulerStatus } from "./research/ResearchScheduler.js";

export { ToolRegistry } from "./tools/ToolRegistry.js";
export { SystemStatusTool } from "./tools/SystemStatusTool.js";
export { CurrentTimeTool, CalculatorTool, SaveNoteTool } from "./tools/builtins.js";
export { WebFetchTool, WebSearchTool } from "./tools/web.js";
export type { NetProvider } from "./tools/web.js";
export type { PermissionRequest } from "@sable/shared";
export { toToolSpec } from "./tools/Tool.js";
export { zodToJsonSchema } from "./tools/jsonSchema.js";
export type { Tool, ToolContext, ToolResult } from "./tools/Tool.js";

export { AgentRegistry } from "./agents/AgentRegistry.js";
export { BaseAgent } from "./agents/BaseAgent.js";
export { GeneralAgent } from "./agents/GeneralAgent.js";
export { ResearchAgent } from "./agents/ResearchAgent.js";
export { CodingAgent } from "./agents/CodingAgent.js";
export { ForgeAgent } from "./agents/ForgeAgent.js";

export {
  InspectProjectTool,
  SearchCodeTool,
  ReadSourceTool,
  InspectHistoryTool,
  ReadDiffTool,
  RunCheckTool,
  SelfCheckTool,
} from "./forge/tools.js";
export type {
  ForgeProvider,
  ProjectMap,
  SearchHit,
  SourceFile,
  GitInfo,
  CheckName,
  CheckResult,
} from "./forge/Forge.js";
// Self-modification governance (Phase 3 foundation): the constitution + the
// change classifier. Ability is never authorization; autonomy never means
// unvalidated. See docs/EVOLUTION.md.
export { CONSTITUTION, protectedMatch, isOpenPath, isSafeEditPath } from "./forge/constitution.js";
export type { ProtectedRule } from "./forge/constitution.js";
export { extractReferences, primarySuspects } from "./forge/diagnose.js";
export type { CodeReference } from "./forge/diagnose.js";
export { SelfModificationPolicy } from "./forge/policy.js";
export type {
  ChangeProposal,
  ProposedFile,
  ChangeKind,
  RiskTag,
  Tier,
  PolicyDecision,
} from "./forge/policy.js";
export { SelfModifier } from "./forge/SelfModifier.js";
export type { SelfEdit, SelfModResult, SelfModStatus, ApplyOptions, SelfModifyProvider } from "./forge/SelfModifier.js";
export type { MutationProvider } from "./forge/MutationProvider.js";
export { SelfModifyTool } from "./forge/selfModifyTool.js";
export { Deployer } from "./forge/Deployer.js";
export type { DeployResult, DeployStatus, DeployOptions } from "./forge/Deployer.js";
export { Sentinel } from "./forge/Sentinel.js";
export type { SentinelStatus, CheckSnapshot, DetectedIssue } from "./forge/Sentinel.js";
export { AutoRepair } from "./forge/AutoRepair.js";
export type { RepairResult, RepairStatus, FixProposer, AutoRepairOptions } from "./forge/AutoRepair.js";
export { RegressionMemory, regressionSignature } from "./forge/RegressionMemory.js";
export type { FixRecord } from "./forge/RegressionMemory.js";
export type { Agent, AgentInput, AgentResult, AgentServices } from "./agents/Agent.js";

export { SkillRegistry } from "./skills/SkillRegistry.js";
export { parseSkillMarkdown } from "./skills/Skill.js";
export type { Skill } from "./skills/Skill.js";

export { SelfHistory } from "./self/SelfHistory.js";
export type { SelfAgent, SelfEvent, SelfEventKind, SelfHistorySnapshot } from "./self/SelfHistory.js";

export { ContextManager } from "./context/ContextManager.js";
export { buildSystemPrompt } from "./context/persona.js";
export type { PersonaContext } from "./context/persona.js";
export {
  scorePersonaAdherence,
  runPersonaEval,
  PERSONA_PROBES,
  CORPORATE_REFLEXES,
} from "./eval/personaAdherence.js";
export type {
  AdherenceResult,
  AdherenceViolation,
  PersonaProbe,
  ProbeResult,
  PersonaEvalReport,
} from "./eval/personaAdherence.js";
export { TaskManager } from "./tasks/TaskManager.js";
export type { Task, TaskStatus, TaskStep } from "./tasks/TaskManager.js";
export { Orchestrator } from "./orchestrator/Orchestrator.js";

// Perception — socially-intelligent turn-taking decision core (Phase 1: audio).
export * from "./perception/index.js";
