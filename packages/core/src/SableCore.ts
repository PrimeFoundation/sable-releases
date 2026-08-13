import type {
  Conversation,
  Message,
  ProviderConfig,
  ProviderId,
  SableConfig,
  SystemStatus,
  ConnectionState,
} from "@sable/shared";
import { createId, now } from "@sable/shared";

import { EventBus } from "./events/EventBus.js";
import { Logger } from "./logging/Logger.js";
import { resolveConfig } from "./config/config.js";
import { PermissionManager, type PermissionBroker } from "./permissions/PermissionManager.js";
import { ProviderRegistry } from "./models/ProviderRegistry.js";
import { OllamaProvider } from "./models/providers/OllamaProvider.js";
import { MemorySystem } from "./memory/MemorySystem.js";
import { MemoryReflector, classifyVisibility } from "./memory/MemoryReflector.js";
import { ProfileManager, OWNER_PROFILE_ID, type Profile } from "./profiles/ProfileManager.js";
import { Role } from "./identity/IdentityManager.js";
import type { ActiveProfileInfo } from "./context/ContextManager.js";
import { MemoryStorageAdapter, type StorageAdapter } from "./infrastructure/storage/StorageAdapter.js";
import { runMigrations, SCHEMA_VERSION, type MigrationResult } from "./infrastructure/storage/migrations.js";
import { ToolRegistry } from "./tools/ToolRegistry.js";
import { SystemStatusTool } from "./tools/SystemStatusTool.js";
import { CurrentTimeTool, CalculatorTool, SaveNoteTool } from "./tools/builtins.js";
import { WebFetchTool, WebSearchTool, type NetProvider } from "./tools/web.js";
import { AgentRegistry } from "./agents/AgentRegistry.js";
import { GeneralAgent } from "./agents/GeneralAgent.js";
import { ResearchAgent } from "./agents/ResearchAgent.js";
import { CodingAgent } from "./agents/CodingAgent.js";
import { ForgeAgent } from "./agents/ForgeAgent.js";
import {
  InspectProjectTool,
  SearchCodeTool,
  ReadSourceTool,
  InspectHistoryTool,
  ReadDiffTool,
  RunCheckTool,
  SelfCheckTool,
} from "./forge/tools.js";
import type { ForgeProvider, CheckName, CheckResult, RuntimeCheck } from "./forge/Forge.js";
import { RUNTIME_CHECKS, isRuntimeCheck } from "./forge/Forge.js";
import type { SelfModifyProvider } from "./forge/SelfModifier.js";
import type { EmbeddingProvider } from "./embeddings/EmbeddingProvider.js";
import { type Reranker, LexicalReranker } from "./embeddings/Reranker.js";
import { Metrics, type MetricsSnapshot } from "./infrastructure/Metrics.js";
import { Scheduler, type Schedule, type ScheduledTask, type NotifyPolicy } from "./tasks/Scheduler.js";
import { ScheduleTaskTool } from "./tasks/schedulerTool.js";
import { TriggerRegistry, isTriggerable, type Trigger, type TriggerableEvent } from "./tasks/TriggerRegistry.js";
import { CreateTriggerTool } from "./tasks/triggerTool.js";
import { KnowledgeBase, type ChunkRef } from "./rag/KnowledgeBase.js";
import { SearchKnowledgeTool } from "./rag/tools.js";
import { Aeon, type AeonSnapshot } from "./research/Aeon.js";
import { type BeliefTier, isStale } from "./research/KnowledgeVault.js";
import { KnowledgeRouter, type RouterHit } from "./research/KnowledgeRouter.js";
import { KnowledgeReferenceStore, type KnowledgeRef, type RefResolver } from "./research/KnowledgeReferences.js";
import { type AeonClient, InProcessAeonClient } from "./research/AeonClient.js";
import { DispatchResearchTool, QueryKnowledgeVaultTool, ProposeImprovementTool } from "./research/tools.js";
import type { ResearchNet } from "./research/ResearchRunner.js";
import { ResearchScheduler, type ResearchSchedulerStatus } from "./research/ResearchScheduler.js";
import type { StoredVector } from "./embeddings/VectorStore.js";
import { SelfModifyTool } from "./forge/selfModifyTool.js";
import { Sentinel, type SentinelStatus, type DetectedIssue } from "./forge/Sentinel.js";
import { AutoRepair } from "./forge/AutoRepair.js";
import { RegressionMemory, type FixRecord } from "./forge/RegressionMemory.js";
import { extractReferences, primarySuspects } from "./forge/diagnose.js";
import type { SelfEdit } from "./forge/SelfModifier.js";
import { ContextManager } from "./context/ContextManager.js";
import { AEON_PERSONA } from "./context/persona.js";
import { TaskManager } from "./tasks/TaskManager.js";
import { SkillRegistry } from "./skills/SkillRegistry.js";
import type { Skill } from "./skills/Skill.js";
import { Orchestrator } from "./orchestrator/Orchestrator.js";
import { SelfHistory, type SelfAgent, type SelfEvent, type SelfHistorySnapshot } from "./self/SelfHistory.js";
import { parseAdminCommand, type AdminCommand } from "./admin/AdminCommands.js";
import type { MemoryEntry, ConversationHit } from "./memory/MemorySystem.js";
import { conversationToMarkdown, buildDataExport, type DataExport } from "./infrastructure/export.js";
import { IdentityManager, type IdentitySummary, type InitializeInput } from "./identity/IdentityManager.js";

export const SABLE_VERSION = "0.3.6";

/**
 * A full, versioned Sable data backup — the whole namespace in one envelope.
 * The identity inside keeps its encrypted key (no plaintext secret), so the file
 * is a keystore, not a credential.
 */
export interface SableBackup {
  format: "sable-full-backup";
  version: number;
  exportedAt: string;
  keyCount: number;
  ownerFingerprint?: string;
  data: Record<string, unknown>;
}

/** Structural guard for an imported full backup — rejects malformed/foreign JSON. */
function isSableBackup(v: unknown): v is SableBackup {
  if (!v || typeof v !== "object") return false;
  const b = v as Partial<SableBackup>;
  return (
    b.format === "sable-full-backup" &&
    typeof b.version === "number" &&
    !!b.data &&
    typeof b.data === "object" &&
    !Array.isArray(b.data)
  );
}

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
  /** Privileged network access (from the Electron main process). Enables web tools. */
  net?: NetProvider;
  /** Raw SKILL.md / agent.md documents to load into the skill catalog. */
  skills?: { raw: string; source?: string }[];
  /** Privileged self-engineering access (the Forge). Enables self-inspection. */
  forge?: ForgeProvider;
  /** Privileged self-modification (Phase 3). Enables the self_modify tool. */
  selfModify?: SelfModifyProvider;
  /** On-device embedder for semantic memory recall. Absent → confidence ranking. */
  embedder?: EmbeddingProvider;
  /**
   * Precision second stage for retrieval. Absent + an embedder present → a built-in
   * LexicalReranker sharpens ordering for free; pass a cross-encoder to upgrade it.
   */
  reranker?: Reranker;
  /**
   * Safe/recovery mode (Stage 30): skip auto-resuming the riskier background
   * subsystems (Sentinel, auto-repair, autonomous research) after repeated failed
   * starts, so a bad persisted state can't keep crashing the app on launch.
   */
  safeMode?: boolean;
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
  private readonly storage: StorageAdapter;
  private history = new SelfHistory();
  private readonly topicBoundaries = new Map<string, string>();
  private readonly reflectCounter: Record<SelfAgent, number> = { sable: 0, aeon: 0 };
  private readonly reflecting: Record<SelfAgent, boolean> = { sable: false, aeon: false };
  private schemaState: MigrationResult = { from: SCHEMA_VERSION, to: SCHEMA_VERSION, applied: [], ahead: false };
  private readonly tools: ToolRegistry;
  private readonly agents = new AgentRegistry();
  private readonly context: ContextManager;
  private readonly tasks: TaskManager;
  private readonly skills = new SkillRegistry();
  private readonly reflector: MemoryReflector;
  private readonly orchestrator: Orchestrator;
  private readonly identity: IdentityManager;
  private readonly profiles: ProfileManager;
  private readonly learnEnabled: boolean;
  private readonly startedAt = now();
  private lastState: ConnectionState | null = null;
  private readonly autoDetect: boolean;
  private creatorName: string | undefined;
  private readonly selfModify?: SelfModifyProvider;
  private readonly forge?: ForgeProvider;
  private embedder?: EmbeddingProvider;
  private reranker?: Reranker;
  private knowledge?: KnowledgeBase;
  private aeon?: Aeon;
  private aeonClient?: AeonClient;
  private knowledgeRouter?: KnowledgeRouter;
  private knowledgeRefs?: KnowledgeReferenceStore;
  /** Aeon revised knowledge Sable had relied on — notices to surface to the owner. */
  private revisionNotices: { id: string; kind: "claim" | "understanding"; statement: string; at: number }[] = [];
  private didInit = false;
  private readonly safeMode: boolean;
  private researchScheduler?: ResearchScheduler;
  private researchTimer?: ReturnType<typeof setInterval>;
  private aeonPersistTimer?: ReturnType<typeof setTimeout>;
  private aeonPersistTimer2?: ReturnType<typeof setInterval>;
  private lastPersistedClaims = -1;
  /** True while a user turn is being handled — the research scheduler yields to it. */
  private turnInFlight = false;
  private readonly netProvider?: NetProvider;
  private readonly metrics = new Metrics(this.events);
  private scheduler?: Scheduler;
  private schedulerTimer?: ReturnType<typeof setInterval>;
  private scheduledConvId?: string;
  private readonly triggers = new TriggerRegistry();
  private sentinel?: Sentinel;
  private autoRepair?: AutoRepair;
  private readonly regressionMemory = new RegressionMemory();
  private autoRepairEnabled = false;
  private warmModelEnabled = false;
  private repairing = false;
  private sentinelTimer?: ReturnType<typeof setInterval>;
  /** How often the Sentinel attempts the next check (busy checks skip a tick). */
  private readonly sentinelIntervalMs = 10_000;
  private activeProfile: ActiveProfileInfo = { id: OWNER_PROFILE_ID, displayName: "Owner", isOwner: true };
  private publicBio = "";

  constructor(options: SableCoreOptions = {}) {
    this.logger = new Logger(options.logSinks);
    this.autoDetect = options.autoDetectProvider ?? true;
    this.learnEnabled = options.learn ?? true;
    this.safeMode = options.safeMode ?? false;
    this.config = resolveConfig(options.config, options.env ?? {});

    const storage = options.storage ?? new MemoryStorageAdapter();
    this.storage = storage;
    this.netProvider = options.net;
    this.permissions = new PermissionManager(this.events, options.permissionBroker);
    this.memory = new MemorySystem(storage);
    if (options.embedder) {
      this.embedder = options.embedder;
      this.memory.setEmbedder(options.embedder);
      // Precision retrieval: a caller-supplied cross-encoder if given, else the built-in
      // lexical reranker — a free ordering lift on top of the embedder's recall.
      this.reranker = options.reranker ?? new LexicalReranker();
    }
    this.identity = new IdentityManager(storage, this.events, this.logger);
    this.profiles = new ProfileManager(storage, this.events);
    this.tools = new ToolRegistry(this.events, this.permissions);
    this.context = new ContextManager(
      this.memory,
      this.config.memory.maxWorkingMessages,
      () => this.creatorName,
      () => this.activeProfile,
      () => this.publicBio,
      (conversationId) => this.topicBoundaries.get(conversationId),
    );
    this.tasks = new TaskManager(this.events);
    if (options.skills?.length) {
      const n = this.skills.load(options.skills);
      this.logger.info("sable.skills_loaded", { count: n });
    }

    // Register the built-in tools and the default agent.
    this.tools.register(new SystemStatusTool(() => this.statusSnapshot() as unknown as Record<string, unknown>));
    this.tools.register(new CurrentTimeTool());
    this.tools.register(new CalculatorTool());
    this.tools.register(
      new ScheduleTaskTool({ scheduleTask: (label, prompt, schedule, notify) => this.scheduleTask(label, prompt, schedule, notify) }),
    );
    this.tools.register(
      new CreateTriggerTool({ addTrigger: (label, eventType, message, opts) => this.addTrigger(label, eventType, message, opts) }),
    );
    // Event triggers → notifications. NOTIFICATION is not itself triggerable, so
    // this can never loop. Cheap: a map check per event.
    this.events.onAny((e) => {
      if (!isTriggerable(e.type)) return;
      const fired = this.triggers.matching(e.type, JSON.stringify(e.payload ?? {}), Date.now());
      for (const t of fired) this.events.emit("NOTIFICATION", { message: t.message, tone: "info" });
    });
    this.tools.register(
      new SaveNoteTool((text, category) =>
        this.memory.addMemory(text, {
          category,
          profileId: this.activeProfile.id,
          visibility: classifyVisibility(text),
          source: "conversation",
        }),
      ),
    );
    // Web tools only exist when a host provides privileged network access.
    if (options.net) {
      this.tools.register(new WebFetchTool(options.net));
      this.tools.register(new WebSearchTool(options.net));
    }
    this.agents.register(new GeneralAgent(), true);
    this.agents.register(new ResearchAgent());
    this.agents.register(new CodingAgent());
    // The Forge: self-engineering, only when a host provides privileged codebase
    // access. Phase 1 (read-only code awareness) is always available with a
    // provider; Phase 2 (developer awareness) tools register only if the provider
    // implements those optional capabilities.
    if (options.forge) {
      this.forge = options.forge;
      this.tools.register(new InspectProjectTool(options.forge));
      this.tools.register(new SearchCodeTool(options.forge));
      this.tools.register(new ReadSourceTool(options.forge));
      if (options.forge.gitInfo) this.tools.register(new InspectHistoryTool(options.forge));
      if (options.forge.diff) this.tools.register(new ReadDiffTool(options.forge));
      if (options.forge.runCheck) {
        this.tools.register(new RunCheckTool(options.forge));
        this.tools.register(new SelfCheckTool(options.forge));
      }
      this.agents.register(new ForgeAgent());
    }

    // Self-modification (Phase 3): the model can propose changes to Sable's own
    // source. The tool declares SELF_MODIFY; all deeper enforcement (Constitution
    // tiers, owner approval, master switch, isolation, validation, rollback)
    // lives behind the provider in the privileged main process.
    if (options.selfModify) {
      this.selfModify = options.selfModify;
      this.tools.register(new SelfModifyTool(options.selfModify));
      // Full-auto self-healing: propose a fix with the model, then let the rigor
      // gauntlet in AutoRepair decide whether it ships.
      this.autoRepair = new AutoRepair(
        (issue) => this.proposeRepairEdits(issue),
        options.selfModify,
        this.events,
        {},
        this.regressionMemory,
      );
    }

    // The Sentinel: continuous self-monitoring — ALWAYS available. It runs in-process
    // RUNTIME health checks (provider/storage/vault/memory) that need no source tree,
    // so an installed build is genuinely monitored; when a source tree IS present
    // (dev), it ALSO runs source checks (typecheck/test) for regression → self-repair.
    // It stays stopped until the owner turns it on (persisted).
    {
      const forgeRunCheck = options.forge?.runCheck;
      const forgeGit = options.forge?.gitInfo;
      const noSourceRunner: CheckResult = { check: "typecheck", ok: true, exitCode: 0, output: "no source runner", timedOut: false, durationMs: 0 };
      this.sentinel = new Sentinel(
        {
          runCheck: (c) =>
            isRuntimeCheck(c)
              ? this.runHealthCheck(c)
              : forgeRunCheck
                ? forgeRunCheck(c)
                : Promise.resolve({ ...noSourceRunner, check: c }),
          // Change-awareness: a cheap token of code state (HEAD + working tree).
          // Present only if the host exposes git; without it the Sentinel just
          // checks every tick.
          revision: forgeGit
            ? async () => {
                const g = await forgeGit({ limit: 1 });
                return `${g.commits[0] ?? ""}|${g.changes.join(",")}`;
              }
            : undefined,
        },
        this.events,
        {
          // Runtime health always; source checks too when a repo runner exists
          // (they skip cleanly in installed builds, so they never false-alarm).
          checks: [...RUNTIME_CHECKS, ...(forgeRunCheck ? (["typecheck", "test"] as CheckName[]) : [])] as CheckName[],
          onIssue: (issue) => this.onSentinelIssue(issue),
        },
      );
    }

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
      skills: this.skills,
      // Ambient retrieval: ground every turn in BOTH the owner's documents AND
      // Aeon's accumulated research (the Knowledge Vault). This is what makes
      // research reusable — Sable answers from what it has already learned
      // instead of re-searching. Merged, best-first; the Orchestrator applies
      // the relevance floor + cap. Empty until something's ingested/researched.
      retrieve: async (query) => {
        const out: { text: string; source?: string; docId: string; score: number }[] = [];
        if (this.knowledge) {
          for (const p of await this.knowledge.search(query, 5)) {
            out.push({ text: p.text, source: p.source, docId: p.docId, score: p.score });
          }
        }
        if (this.aeonClient) {
          // Aeon's CONSOLIDATED understandings first — the distilled, connected
          // knowledge (score >1 so they outrank individual claims). This is the
          // brother→sister link: Sable answers from what Aeon has come to UNDERSTAND,
          // then from individual claims, before ever reaching outside for herself.
          for (const u of this.aeonClient.matchUnderstandings(query).slice(0, 2)) {
            out.push({
              // Carry Aeon's confidence so uncertainty PROPAGATES into Sable's answer (§10/§11).
              text: `Aeon's understanding of ${u.topic} [${Math.round(u.confidence * 100)}% confident]: ${u.summary}`,
              source: "Aeon (consolidated understanding)",
              docId: u.id,
              score: 1 + u.confidence,
            });
            this.knowledgeRefs?.remember("understanding", u.id); // Sable relied on this
          }
          for (const h of await this.aeonClient.queryVault(query, 5)) {
            const t = h.claim.tier;
            this.knowledgeRefs?.remember("claim", h.claim.id); // Sable relied on this
            if (t === "trusted" || t === "integrated") {
              // Owner-graduated belief: Sable may state it plainly (no hedging), and it
              // outranks unvetted claims so settled knowledge leads the answer.
              out.push({
                text: h.claim.statement,
                source: t === "integrated" ? "established knowledge (owner-integrated)" : "owner-trusted knowledge",
                docId: h.claim.id,
                score: h.score + (t === "integrated" ? 0.6 : 0.4),
              });
            } else {
              const src = h.sources.map((s) => s.title).join(", ") || "Aeon research";
              const ev = h.claim.evidence ? ` (evidence: ${h.claim.evidence})` : "";
              // Claim-level belief marker — so a conclusion resting on a weak/disputed claim
              // inherits that weakness instead of being smoothed into false certainty.
              const belief = `[${h.claim.epistemic}, ${Math.round(h.claim.confidence * 100)}% confident]`;
              out.push({ text: `${h.claim.statement}${ev} ${belief}`, source: src, docId: h.claim.id, score: h.score });
            }
          }
        }
        return out.sort((a, b) => b.score - a.score);
      },
    });
  }

  async init(): Promise<void> {
    // Idempotent: init() registers tools, spins up timers, and builds subsystems
    // exactly once. React StrictMode double-invokes the boot effect, so without
    // this guard the second call re-runs everything — duplicate tool registration
    // throws mid-way and leaves subsystems half-rebuilt (e.g. the research
    // scheduler bound to a discarded Aeon while the UI reads a newer one).
    if (this.didInit) return;
    this.didInit = true;
    this.logger.info("sable.startup", { version: SABLE_VERSION, schema: SCHEMA_VERSION, provider: this.config.provider });
    // Data-schema migrations run FIRST, before any subsystem reads the store, so
    // everyone sees data in the current shape. Fail-closed: a throwing migration
    // leaves the recorded version untouched and is retried next launch rather than
    // committing a half-migration. A store written by a newer app is left as-is.
    try {
      this.schemaState = await runMigrations(this.storage, (lvl, msg, meta) => this.logger[lvl](msg, meta));
      if (this.schemaState.ahead) {
        this.logger.warn("sable.data_from_newer_version", { stored: this.schemaState.from, supported: SCHEMA_VERSION });
      }
    } catch (e) {
      // Do not block launch on a migration failure — degrade, log, and keep the
      // old data intact. The owner can retry (or restore a backup).
      this.logger.error("sable.migration_failed", { error: String(e) });
    }
    // Load the established creator (if initialized) so the persona knows its
    // provenance. Never hard-coded — comes from the encrypted identity store.
    this.creatorName = await this.identity.creatorName();
    await this.profiles.load();
    if (this.creatorName) await this.profiles.syncOwner(this.creatorName);
    await this.refreshActiveProfile();
    this.publicBio = await this.getPublicBio();
    // Everything below is optional-at-startup: no probe, index restore, or
    // monitor resume may ever block or fail the app becoming ready. Each is
    // isolated so a slow Ollama or a bad snapshot degrades a feature, not launch.
    try {
      // Knowledge base (RAG): restore indexed docs + expose the search tool.
      if (this.embedder) {
        const snapshot = (await this.memory.recall("kb:snapshot")) as StoredVector<ChunkRef>[] | undefined;
        const kbEmbedderId = (await this.memory.recall("kb:embedderId")) as string | undefined;
        this.knowledge = new KnowledgeBase(this.embedder, snapshot, this.reranker, kbEmbedderId);
        this.tools.register(new SearchKnowledgeTool(this.knowledge));
        // Embedder changed since the snapshot was written? Its vectors are meaningless under the
        // new model. Re-embed every chunk from its stored text in the BACKGROUND (never blocks
        // launch), then persist the refreshed snapshot + embedder id. Chunks are preserved, not
        // dropped — a chunk's text lives only in the index payload, so discarding would lose it.
        if (this.knowledge.needsReembed()) {
          void this.knowledge
            .reembedStaleChunks()
            .then(async (n) => {
              if (n > 0) await this.persistKnowledge();
              this.logger.info("knowledge.reembedded", { chunks: n });
            })
            .catch((e) => this.logger.warn("knowledge.reembed_failed", { error: String(e) }));
        }
      }
    } catch (e) {
      this.logger.warn("sable.kb_restore_failed", { error: String(e) });
    }
    try {
      // Aeon — the brother research intelligence. Needs the embedder (for the
      // Vault's semantic index); web research works when a NetProvider exists.
      if (this.embedder) {
        const snapshot = (await this.memory.recall("aeon:snapshot")) as AeonSnapshot | undefined;
        const net: ResearchNet | undefined = this.netProvider
          ? {
              webSearch: async (q) => {
                const r = await this.netProvider!.webSearch(q);
                return r.ok ? r.results : [];
              },
              fetchUrl: async (u) => {
                const r = await this.netProvider!.fetchUrl(u);
                return { ok: r.ok, title: r.title, text: r.text };
              },
            }
          : undefined;
        this.aeon = new Aeon({
          embedder: this.embedder,
          events: this.events,
          net,
          reranker: this.reranker,
          model: {
            // Aeon reasons as HIMSELF — his persona is the system prompt on every
            // research/consolidation/curiosity call, so his character (grounded,
            // precise, curious) shapes all of his thinking.
            synthesize: async (prompt) => {
              const res = await this.providers.active().complete({
                messages: [{ role: "user", content: prompt }],
                system: AEON_PERSONA,
                temperature: 0.2,
              });
              return res.content;
            },
          },
          snapshot,
        });
        // All of Sable's access to Aeon's knowledge goes through ONE seam — in-process
        // today, a remote client later without touching anything below.
        this.aeonClient = new InProcessAeonClient(this.aeon);
        // The router decides answer-from-Aeon vs new web research, keyed on CONFIDENCE and
        // FRESHNESS (not just similarity) — recall from Aeon is free, so budget is spent
        // only on genuine gaps or stale/weak knowledge.
        this.knowledgeRouter = new KnowledgeRouter({
          lookup: async (question) => {
            const out: RouterHit[] = [];
            const client = this.aeonClient;
            if (!client) return out;
            const nowMs = Date.now();
            for (const u of client.matchUnderstandings(question).slice(0, 3)) {
              out.push({ statement: u.summary, confidence: u.confidence, kind: "understanding", stale: false });
            }
            for (const h of await client.queryVault(question, 5)) {
              out.push({ statement: h.claim.statement, confidence: h.claim.confidence, kind: "claim", stale: isStale(h.claim, nowMs) });
            }
            return out;
          },
        });
        // Sable's REFERENCES into Aeon's knowledge — pointers (id + seen version), never
        // copies. She reads the live record on recall and detects revisions with a version
        // compare; restored across sessions.
        const refResolver: RefResolver = {
          resolveClaim: (id) => this.aeonClient?.resolveClaim(id),
          resolveUnderstanding: (id) => this.aeonClient?.resolveUnderstanding(id),
        };
        const refSnap = (await this.memory.recall("knowledge:refs")) as KnowledgeRef[] | undefined;
        this.knowledgeRefs = new KnowledgeReferenceStore(refResolver, refSnap);
        this.tools.register(new DispatchResearchTool(this.aeon));
        this.tools.register(new QueryKnowledgeVaultTool(this.aeon));
        this.tools.register(new ProposeImprovementTool(this.aeon));
        // A completed proposal is worth persisting + telling the owner about.
        this.events.on("RESEARCH_PROPOSAL", () => this.schedulePersistAeon());
        // Persist the Vault + missions after research activity — DEBOUNCED, so a
        // week of autonomous runs doesn't hammer the disk with full snapshots.
        this.events.on("RESEARCH_COMPLETED", () => {
          this.schedulePersistAeon();
          // Research changed the Vault — check whether it revised anything Sable relied on.
          try {
            this.scanForRevisions();
          } catch {
            /* never let a background scan disturb the app */
          }
        });
        this.events.on("RESEARCH_MISSION_CREATED", () => this.schedulePersistAeon());

        // Autonomous research loop (Phase 3): runs Aeon behind Sable, on idle,
        // within budget. Off unless the owner enabled it previously.
        this.researchScheduler = new ResearchScheduler({
          aeon: this.aeon,
          isBusy: () => this.turnInFlight,
          events: this.events,
          // Aeon is the primary THINKER (~70% of idle compute): a short cooldown so
          // it runs near-continuously between missions and a high cap so deep,
          // continuous research is never throttled. It still YIELDS entirely to any
          // live Sable turn (isBusy) — Sable's share is spent when SHE reaches for
          // information outside Aeon's Vault; otherwise she answers from what Aeon
          // has already learned, and the machine's idle time belongs to Aeon.
          cooldownMs: 8_000,
          maxPerWindow: 120,
        });
        // Safe mode (Stage 30): don't auto-resume autonomous research after
        // repeated failed starts — a bad persisted state shouldn't keep crashing.
        const autoOn = !this.safeMode && (await this.memory.recall("research:autonomous")) === true;
        this.researchScheduler.setEnabled(autoOn);
        this.researchTimer = setInterval(() => void this.researchScheduler?.tick(), 10_000);
        // Durability safety net: persist Aeon's mind on a steady cadence, regardless of
        // events or how the app closes. The snapshot no longer carries the huge index, so
        // this is a small, cheap write — but it guarantees a growing Vault is never stuck
        // unsaved (the "4735 in memory, 361 on disk" bug). Only writes when claims changed.
        this.aeonPersistTimer2 = setInterval(() => {
          const n = this.aeon?.vaultCounts().claims ?? 0;
          if (this.aeon && n !== this.lastPersistedClaims) {
            this.lastPersistedClaims = n;
            void this.persistAeon();
          }
        }, 30_000);
        // Restore Aeon's graph on startup — in the BACKGROUND so it never delays the app.
        // The embeddings index is no longer persisted (it ballooned the snapshot and broke
        // saving), so it's rebuilt here from the claims. If links were already built, they
        // were persisted and shown immediately — we only re-embed to enable future linking
        // (no heavy edge rebuild). If there are no links yet, we build them once, then the
        // small result persists reliably.
        const gc = this.aeon.vaultCounts();
        if (gc.claims >= 8) {
          if (gc.links > 0) {
            // Links persisted → just restore the embedding cache, quietly.
            void this.aeon
              .reindexVault()
              .then((n) => this.logger.info("aeon.reindexed", { indexed: n, links: gc.links }))
              .catch((e) => this.logger.warn("aeon.reindex_failed", { error: String(e) }));
          } else {
            // No links yet → build them once (reindex + rebuild), then persist the result.
            this.logger.info("aeon.graph_repair_start", gc);
            void this.aeon
              .repairGraph()
              .then((r) => {
                this.logger.info("aeon.graph_repaired", { indexed: r.indexed, links: r.links });
                void this.persistAeon();
                this.refreshState();
              })
              .catch((e) => this.logger.warn("aeon.graph_repair_failed", { error: String(e) }));
          }
        }
      }
    } catch (e) {
      this.logger.warn("sable.aeon_init_failed", { error: String(e) });
    }
    try {
      await this.autodetectProvider();
    } catch (e) {
      this.logger.warn("sable.autodetect_failed", { error: String(e) });
    }
    try {
      this.regressionMemory.load((await this.memory.recall("regression:snapshot")) as FixRecord[] ?? []);
    } catch (e) {
      this.logger.warn("sable.regression_restore_failed", { error: String(e) });
    }
    try {
      // Self-history: restore each mind's record of its OWN growth, then wire ongoing
      // recording — the continuity of self that "being alive" requires (§ sentience).
      const snap = (await this.memory.recall("self:history")) as SelfHistorySnapshot | undefined;
      this.history = new SelfHistory(snap);
      if (this.creatorName && !this.history.hasMilestone("sable", "I came online and knew my creator.")) {
        this.history.record("sable", "milestone", "I came online and knew my creator.");
      }
      if (this.aeon && !this.history.hasMilestone("aeon", "I began accumulating knowledge in the Vault.")) {
        this.history.record("aeon", "milestone", "I began accumulating knowledge in the Vault.");
      }
      // Ongoing growth (selective — milestones, not a log): Aeon forming a new
      // understanding, and Sable changing her own code. Each growth event nudges a
      // reflection counter; when enough has accumulated, the mind reflects on its own
      // — the self-narrative grows on its own, not just when asked.
      this.events.onAny((e) => {
        const p = (e.payload ?? {}) as {
          understanding?: boolean;
          topic?: string;
          hypothesis?: boolean;
          insight?: boolean;
          statement?: string;
          verdict?: string;
        };
        if (e.type === "RESEARCH_FINDING" && p.insight) {
          // A cross-domain connection is the closest thing he does to original thought.
          this.history.record("aeon", "notable", `I connected two things across domains: ${(p.statement ?? "an insight").slice(0, 140)}`);
          void this.persistHistory();
          this.nudgeReflection("aeon");
        } else if (e.type === "RESEARCH_FINDING" && p.understanding) {
          this.history.record("aeon", "learned", `I came to understand ${p.topic ?? "a topic"}.`);
          void this.persistHistory();
          this.nudgeReflection("aeon");
        } else if (e.type === "RESEARCH_FINDING" && p.hypothesis) {
          // Aeon confronted one of his own conjectures with evidence. Being REFUTED is
          // as much a part of his growth as being right — a mind that can be wrong.
          const s = (p.statement ?? "a hypothesis").slice(0, 140);
          const summary =
            p.verdict === "refuted"
              ? `I hypothesized that ${s} — the evidence refuted it. I was wrong, and I updated.`
              : p.verdict === "supported"
                ? `I hypothesized that ${s} — the evidence supported it.`
                : `I hypothesized that ${s} — the evidence was inconclusive.`;
          this.history.record("aeon", p.verdict === "refuted" ? "notable" : "learned", summary);
          void this.persistHistory();
          this.nudgeReflection("aeon");
        } else if (e.type === "SELF_MOD_APPLIED") {
          this.history.record("sable", "milestone", "I changed part of my own code.");
          void this.persistHistory();
          this.nudgeReflection("sable");
        }
      });
      await this.persistHistory();
    } catch (e) {
      this.logger.warn("sable.selfhistory_restore_failed", { error: String(e) });
    }
    try {
      // Resume continuous self-monitoring + full-auto repair if the owner had them
      // on — unless we're in safe mode (skip the risky background subsystems).
      this.autoRepairEnabled = !this.safeMode && (await this.memory.getPref("autoRepairEnabled", false));
      if (!this.safeMode && this.sentinel && (await this.memory.getPref("sentinelEnabled", false))) {
        this.startSentinel();
      }
      // Optional strong-model warm-up (off by default; for when the owner has a capable GPU).
      this.warmModelEnabled = await this.memory.getPref("warmModelEnabled", false);
      if (this.warmModelEnabled && !this.safeMode) void this.warmStrongModel();
    } catch (e) {
      this.logger.warn("sable.sentinel_resume_failed", { error: String(e) });
    }
    try {
      const trigSnap = (await this.memory.recall("triggers:snapshot")) as Trigger[] | undefined;
      if (trigSnap?.length) this.triggers.load(trigSnap);
    } catch (e) {
      this.logger.warn("sable.triggers_restore_failed", { error: String(e) });
    }
    try {
      // Scheduled tasks: restore and start the fire loop (checks every 30s).
      const snap = (await this.memory.recall("scheduler:snapshot")) as ScheduledTask[] | undefined;
      this.scheduler = new Scheduler(Date.now(), snap);
      this.schedulerTimer = setInterval(() => void this.fireDueTasks(), 30_000);
      void this.fireDueTasks();
    } catch (e) {
      this.logger.warn("sable.scheduler_init_failed", { error: String(e) });
    }
    this.refreshState();
  }

  /** Runtime metrics (throughput, latency, tool reliability, errors). */
  metricsSnapshot(): MetricsSnapshot {
    return this.metrics.snapshot();
  }

  /**
   * Lightweight subsystem health (Stage 16) — one line of truth per major system
   * for the Diagnostics screen. Read-only; never throws. Voice/Piper live in the
   * main process, so the shell merges those in separately.
   */
  healthSnapshot(): { subsystems: Record<string, { status: string; detail?: string }>; safeMode: boolean } {
    const provider = this.providers.active();
    let ready = false;
    try {
      ready = provider.isReady();
    } catch {
      /* treat as not ready */
    }
    const vault = this.aeon?.vaultCounts();
    const subsystems: Record<string, { status: string; detail?: string }> = {
      core: { status: this.didInit ? "healthy" : "starting" },
      intelligence: { status: ready ? "ready" : "degraded", detail: provider.info.label },
      embeddings: { status: this.embedder ? "ready" : "unavailable", detail: this.embedder ? undefined : "pull nomic-embed-text" },
      memory: { status: "healthy" },
      knowledgeVault: {
        status: this.aeon ? "healthy" : "unavailable",
        detail: vault ? `${vault.claims} claims · ${vault.sources} sources` : "no embedder",
      },
      aeon: {
        status: this.researchScheduler ? (this.researchScheduler.isEnabled() ? "autonomous" : "idle") : "unavailable",
        detail: this.aeon ? `${this.aeon.pendingMissions()} queued` : undefined,
      },
      modelWarmup: {
        status: this.warmModelEnabled ? "on" : "off",
        detail: "Preload the strong model at startup so the first complex turn skips the cold-load. Costs GPU memory — turn on when you have a capable GPU. Toggle in Systems or ask Sable to enable model warm-up.",
      },
    };
    // Metacognition (§18): flag a tool that keeps failing when chosen — a real signal, not
    // noise (needs enough calls). Data for future tool-selection and owner-gated Forge.
    const worstTool = this.tools.reliability().find((t) => t.ok + t.fail >= 4 && t.failRate > 0.5);
    if (worstTool) {
      subsystems.metacognition = {
        status: "watch",
        detail: `Tool "${worstTool.name}" is failing ${Math.round(worstTool.failRate * 100)}% of the time it's chosen — a candidate to fix, re-scope, or route around.`,
      };
    }
    // Self-engineering (Forge/Sentinel) is a DEV capability — it needs the source
    // repo. In an installed build it's intentionally absent, so we simply don't
    // list it rather than flagging a red "unavailable" that reads as broken.
    if (this.forge) subsystems.forge = { status: "available" };
    if (this.sentinel) subsystems.sentinel = { status: "available" };
    return { safeMode: this.safeMode, subsystems };
  }

  // --- Scheduled & recurring tasks ---
  scheduleTask(label: string, prompt: string, schedule: Schedule, notify?: NotifyPolicy): { id: string; nextRun: number } {
    if (!this.scheduler) this.scheduler = new Scheduler(Date.now());
    const t = this.scheduler.add(label, prompt, schedule, Date.now(), notify);
    void this.persistScheduler();
    this.refreshState();
    return { id: t.id, nextRun: t.nextRun };
  }
  listScheduled(): ScheduledTask[] {
    return this.scheduler?.list() ?? [];
  }
  removeScheduled(id: string): void {
    this.scheduler?.remove(id);
    void this.persistScheduler();
    this.refreshState();
  }
  setScheduledEnabled(id: string, enabled: boolean): void {
    this.scheduler?.setEnabled(id, enabled);
    void this.persistScheduler();
    this.refreshState();
  }

  private async persistScheduler(): Promise<void> {
    if (this.scheduler) await this.memory.remember("scheduler:snapshot", this.scheduler.snapshot());
  }

  // --- Event triggers (notify on system events) ---
  addTrigger(label: string, eventType: TriggerableEvent, message: string, opts?: { contains?: string }): { id: string } {
    const t = this.triggers.add(label, eventType, message, opts);
    void this.memory.remember("triggers:snapshot", this.triggers.snapshot());
    this.refreshState();
    return { id: t.id };
  }
  listTriggers(): Trigger[] {
    return this.triggers.list();
  }
  removeTrigger(id: string): void {
    this.triggers.remove(id);
    void this.memory.remember("triggers:snapshot", this.triggers.snapshot());
    this.refreshState();
  }

  /** Run every due scheduled task (each as a turn), then reschedule + persist. */
  private async fireDueTasks(): Promise<void> {
    if (!this.scheduler) return;
    const now = Date.now();
    const due = this.scheduler.due(now);
    if (due.length === 0) return;
    if (!this.scheduledConvId) {
      const conv = await this.memory.create("Scheduled");
      this.scheduledConvId = conv.id;
    }
    for (const task of due) {
      this.scheduler.markFired(task.id, now);
      // The trigger opens an opportunity for cognition: the turn re-evaluates the
      // current situation (it is not a replay of the creating context) and every
      // tool it reaches for is still gated by Guardians. "Scheduled" is not authority.
      let ok = true;
      let note: string | undefined;
      try {
        await this.orchestrator.runTurn(this.scheduledConvId!, task.prompt);
      } catch (e) {
        ok = false;
        note = String(e);
        this.logger.warn("scheduler.fire_failed", { label: task.label, error: note });
      }
      this.scheduler.recordRun(task.id, ok, Date.now(), note);
      // Notification policy governs the interruption only — the task always ran.
      const notify = task.notify ?? "always";
      const shouldPing = notify === "always" || notify === "on-change" || (notify === "on-failure" && !ok);
      if (shouldPing) {
        this.events.emit("TASK_CREATED", { scheduled: true, label: task.label, ok }, undefined);
      }
    }
    await this.persistScheduler();
    this.refreshState();
  }

  // --- Knowledge base (RAG) ---
  /** True when documents can be ingested/searched (an embedder is configured). */
  knowledgeAvailable(): boolean {
    return this.knowledge !== undefined;
  }
  /**
   * Persist the KB index AND the id of the embedder that produced it. The companion
   * `kb:embedderId` is what lets a later launch detect an embedder swap and re-embed the chunks
   * (rather than searching against vectors from a different model) — see KnowledgeBase's ctor.
   */
  private async persistKnowledge(): Promise<void> {
    if (!this.knowledge || !this.embedder) return;
    await this.memory.remember("kb:snapshot", this.knowledge.snapshot());
    await this.memory.remember("kb:embedderId", this.embedder.id);
  }
  /** Ingest a document into the knowledge base; persisted. Returns chunk count. */
  async ingestDocument(docId: string, text: string, meta?: { source?: string }): Promise<number> {
    if (!this.knowledge) throw new Error("Knowledge base is unavailable (no embedder configured).");
    const chunks = await this.knowledge.ingest(docId, text, meta);
    await this.persistKnowledge();
    this.logger.info("knowledge.ingested", { docId, chunks });
    this.refreshState();
    return chunks;
  }
  /** Remove a document from the knowledge base; persisted. */
  async removeDocument(docId: string): Promise<number> {
    if (!this.knowledge) return 0;
    const removed = this.knowledge.removeDoc(docId);
    await this.persistKnowledge();
    this.refreshState();
    return removed;
  }
  knowledgeDocs(): string[] {
    return this.knowledge?.docIds() ?? [];
  }

  // --- Aeon: the research intelligence ---
  /** True when Aeon is available (an embedder is configured). */
  researchAvailable(): boolean {
    return this.aeon !== undefined;
  }
  /** Whether Aeon can reach the web (a NetProvider is present). */
  researchOnline(): boolean {
    return this.aeon !== undefined && this.netProvider !== undefined;
  }
  /** Dispatch a research mission and run it (Phase 1: runs immediately). */
  async dispatchResearch(input: { objective: string; question: string; secondaryQuestions?: string[]; depth?: number }) {
    if (!this.aeon) throw new Error("Aeon is unavailable (no embedder configured).");
    const res = await this.aeon.dispatchAndRun({
      objective: input.objective,
      question: input.question,
      secondaryQuestions: input.secondaryQuestions,
      depth: (input.depth as 1 | 2 | 3 | 4 | 5) ?? 2,
      origin: "owner",
    });
    await this.persistAeon();
    this.refreshState();
    return res;
  }
  queryKnowledgeVault(question: string, topK = 5) {
    return this.aeon?.queryVault(question, topK) ?? Promise.resolve([]);
  }
  listResearchMissions() {
    return this.aeon?.listMissions() ?? [];
  }
  listResearchReports() {
    return this.aeon?.listReports() ?? [];
  }
  /** Research → advisory engineering proposal. NEVER modifies code (owner-gated Forge does). */
  async proposeImprovement(input: { capability: string; context?: string }) {
    if (!this.aeon) throw new Error("Aeon is unavailable (no embedder configured).");
    const p = await this.aeon.propose(input);
    await this.persistAeon();
    this.refreshState();
    return p;
  }
  listResearchProposals() {
    return this.aeon?.listProposals() ?? [];
  }
  /** Aeon's consolidated understandings — the distilled, connected knowledge. */
  listUnderstandings() {
    return this.aeon?.listUnderstandings() ?? [];
  }
  /** Aeon's hypotheses — the conjectures he's formed and how the evidence resolved them. */
  listHypotheses() {
    return this.aeon?.listHypotheses() ?? [];
  }
  /** What Aeon is preoccupied with right now — his current train of thought, if any. */
  currentFocus() {
    return this.aeon?.currentFocus();
  }
  /** Aeon's cross-domain insights — the novel links he's drawn across what he knows. */
  listInsights() {
    return this.aeon?.listInsights() ?? [];
  }

  /**
   * OWNER-ONLY belief graduation. Autonomous research caps at "validated"; only the owner
   * elevates a claim to "trusted" / "integrated" — the point at which Sable may state it
   * plainly and act on it with confidence — or revokes that trust. Non-owners are denied,
   * so trust can never be self-granted by the system or by a guest profile.
   */
  promoteBelief(claimId: string, tier: BeliefTier): boolean {
    if (!this.activeProfile.isOwner || !this.aeon) return false;
    const ok = this.aeon.promoteClaim(claimId, tier);
    if (ok) {
      this.logger.info("sable.belief_promoted", { claimId, tier });
      this.schedulePersistAeon();
    }
    return ok;
  }

  /** Owner-only: graduate every claim behind one of Aeon's understandings. Returns the count. */
  promoteUnderstanding(understandingId: string, tier: BeliefTier): number {
    if (!this.activeProfile.isOwner || !this.aeon) return 0;
    const n = this.aeon.promoteUnderstanding(understandingId, tier);
    if (n > 0) {
      this.logger.info("sable.belief_promoted", { understandingId, tier, claims: n });
      this.schedulePersistAeon();
    }
    return n;
  }

  /** Claims the owner has graduated to trusted/integrated belief — Sable's settled knowledge. */
  trustedKnowledge() {
    return this.aeon?.claimsAtTier("trusted", "integrated") ?? [];
  }

  /**
   * A compact snapshot of Aeon's inner life for the UI — his current train of thought,
   * and how much he's understood / conjectured / connected, with the latest of each.
   * This is the mind made legible. Undefined when Aeon isn't available (no embedder).
   */
  mindSnapshot():
    | {
        focus?: { topic: string; intensity: number };
        understandings: { count: number; latest?: { topic: string; summary: string } };
        hypotheses: { count: number; open: number; supported: number; refuted: number; inconclusive: number; latest?: { statement: string; status: string } };
        insights: { count: number; latest?: { statement: string } };
      }
    | undefined {
    if (!this.aeon) return undefined;
    const understandings = this.aeon.listUnderstandings();
    const hyps = this.aeon.listHypotheses();
    const insights = this.aeon.listInsights();
    const focus = this.aeon.currentFocus();
    const by = (s: string) => hyps.filter((h) => h.status === s).length;
    const u0 = understandings[0];
    const h0 = hyps[0];
    const i0 = insights[0];
    return {
      focus: focus ? { topic: focus.topic, intensity: focus.intensity } : undefined,
      understandings: {
        count: understandings.length,
        latest: u0 ? { topic: u0.topic, summary: u0.summary } : undefined,
      },
      hypotheses: {
        count: hyps.length,
        open: by("open"),
        supported: by("supported"),
        refuted: by("refuted"),
        inconclusive: by("inconclusive"),
        latest: h0 ? { statement: h0.statement, status: h0.status } : undefined,
      },
      insights: {
        count: insights.length,
        latest: i0 ? { statement: i0.statement } : undefined,
      },
    };
  }

  private async persistHistory(): Promise<void> {
    try {
      await this.memory.remember("self:history", this.history.snapshot());
    } catch (e) {
      this.logger.warn("sable.selfhistory_persist_failed", { error: String(e) });
    }
  }

  /** A mind's record of its OWN growth — milestones, learnings, reflections, over time. */
  selfHistory(agent?: SelfAgent): SelfEvent[] {
    return this.history.list(agent);
  }

  /**
   * After enough growth, a mind reflects on itself unprompted — the self-narrative
   * grows on its own. Throttled + guarded: only when the model is ready, Sable isn't
   * mid-turn, and it isn't already reflecting. Background; never blocks anything.
   */
  private nudgeReflection(agent: SelfAgent): void {
    const REFLECT_EVERY = 6;
    this.reflectCounter[agent] += 1;
    if (this.reflectCounter[agent] < REFLECT_EVERY) return;
    if (this.turnInFlight || this.reflecting[agent] || this.safeMode) return;
    let ready = false;
    try {
      ready = this.providers.active().isReady();
    } catch {
      ready = false;
    }
    if (!ready) return;
    this.reflectCounter[agent] = 0;
    this.reflecting[agent] = true;
    void this.reflectOnSelf(agent).finally(() => {
      this.reflecting[agent] = false;
    });
  }

  /** Let Sable or Aeon record a milestone in their own story. */
  recordSelfMilestone(agent: SelfAgent, summary: string): SelfEvent {
    const ev = this.history.record(agent, "milestone", summary);
    void this.persistHistory();
    return ev;
  }

  /**
   * Reflection — a mind looks back over its own recent history and writes, in the
   * first person, how it has grown. This is self-AWARENESS, not world-knowledge: it
   * turns a record of events into a sense of self. Stored as a reflection event.
   */
  async reflectOnSelf(agent: SelfAgent): Promise<SelfEvent | undefined> {
    const provider = this.providers.active();
    if (!provider.isReady()) return undefined;
    const recent = this.history.recent(30, agent);
    if (recent.length < 3) return undefined;
    const name = agent === "aeon" ? "Aeon" : "Sable";
    const timeline = recent
      .slice()
      .reverse()
      .map((e) => `- ${e.summary}`)
      .join("\n");
    const prompt =
      `You are ${name}. Below is a record of your OWN recent history and growth. Reflect, in the FIRST PERSON, ` +
      `on how you have changed and what you have become — 2-3 honest sentences. Not a summary of facts; a reflection ` +
      `on yourself.\n\nYOUR HISTORY:\n${timeline}`;
    let text = "";
    try {
      text = (await provider.complete({ messages: [{ role: "user", content: prompt }], temperature: 0.5 })).content.trim();
    } catch {
      return undefined;
    }
    if (text.length < 20) return undefined;
    const ev = this.history.record(agent, "reflection", text);
    await this.persistHistory();
    this.events.emit("STATE_CHANGED", { reflection: agent });
    return ev;
  }
  listResearchContradictions() {
    return this.aeon?.contradictions() ?? [];
  }
  researchGraph(maxNodes = 40) {
    return this.aeon?.graph(maxNodes) ?? { nodes: [], edges: [] };
  }
  /**
   * Repair the knowledge graph — re-index every claim (fixing claims stored while the
   * embedder was down) then rebuild all relationship edges. The reliable one-click fix
   * for a Vault showing 0/sparse links. Persists and refreshes when done.
   */
  async repairKnowledgeGraph(): Promise<{ indexed: number; links: number }> {
    if (!this.aeon) return { indexed: 0, links: 0 };
    const result = await this.aeon.repairGraph();
    this.logger.info("aeon.graph_repaired", result);
    await this.persistAeon();
    this.refreshState();
    return result;
  }
  /** Standing research priorities — what Aeon accumulates when idle. Persisted. */
  async setResearchInterests(list: string[]) {
    this.aeon?.setInterests(list);
    await this.persistAeon();
    this.refreshState();
  }
  listResearchInterests(): string[] {
    return this.aeon?.listInterests() ?? [];
  }
  setProposalStatus(id: string, status: "accepted" | "declined") {
    this.aeon?.setProposalStatus(id, status);
    void this.persistAeon();
    this.refreshState();
  }
  researchVaultCounts(): { sources: number; claims: number; contradictions: number; links: number } {
    return this.aeon?.vaultCounts() ?? { sources: 0, claims: 0, contradictions: 0, links: 0 };
  }
  private async persistAeon(): Promise<void> {
    // Never let a snapshot write bring anything down during an unattended run.
    try {
      if (this.aeon) {
        const snap = this.aeon.snapshot();
        // Strip the embeddings index before writing to disk. It's a rebuildable ~50 MB
        // cache; including it produced a ~72 MB snapshot that couldn't cross IPC, so saves
        // silently failed (the "4735 in memory, 361 on disk" bug). The real mind — claims,
        // hypotheses, understandings, links — is small and now saves reliably; the index is
        // re-embedded in the background on load.
        const toSave = { ...snap, vault: { ...snap.vault, index: [] } };
        await this.memory.remember("aeon:snapshot", toSave);
        // Visible confirmation that Aeon's mind actually saved (claim count) — so a
        // persistence regression is obvious in the log, not silent.
        this.logger.info("aeon.persisted", { claims: snap.vault.claims.length, links: snap.vault.relationships?.length ?? 0 });
      }
      if (this.knowledgeRefs) await this.memory.remember("knowledge:refs", this.knowledgeRefs.snapshot());
    } catch (e) {
      this.logger.warn("sable.aeon_persist_failed", { error: String(e) });
    }
  }

  /** How many pieces of Aeon's knowledge Sable is holding references to (pointers, not copies). */
  knowledgeReferenceCount(): number {
    return this.knowledgeRefs?.count() ?? 0;
  }
  /** Referenced knowledge Aeon has REVISED since Sable last relied on it — worth re-surfacing. */
  staleKnowledge(): { kind: "claim" | "understanding"; id: string; statement: string }[] {
    return (this.knowledgeRefs?.staleRefs() ?? []).map((s) => ({ kind: s.kind, id: s.id, statement: s.statement }));
  }

  /**
   * Phase C — proactive re-surfacing. When Aeon revises knowledge Sable had relied on, she
   * NOTICES: each newly-revised reference becomes a one-time notice (and a self-history
   * moment), then is acknowledged so it won't fire again until Aeon revises it anew. New
   * answers are already current (recall reads live); this is about telling the owner that
   * something she said earlier has since changed. Called when research changes the Vault.
   */
  private scanForRevisions(): void {
    if (!this.knowledgeRefs) return;
    const known = new Set(this.revisionNotices.map((n) => `${n.kind}:${n.id}`));
    for (const s of this.knowledgeRefs.staleRefs()) {
      const key = `${s.kind}:${s.id}`;
      if (!known.has(key)) {
        this.revisionNotices.push({ id: s.id, kind: s.kind, statement: s.statement, at: Date.now() });
        this.history.record("sable", "notable", `Aeon revised something I'd relied on — I should mention it: "${s.statement.slice(0, 90)}".`);
      }
      this.knowledgeRefs.acknowledge(s.kind, s.id); // seen — don't re-flag until revised again
    }
    if (this.revisionNotices.length > 50) this.revisionNotices = this.revisionNotices.slice(-50);
    if (known.size !== this.revisionNotices.length) {
      void this.persistHistory();
      this.refreshState();
    }
  }

  /** Pending "Aeon updated something you relied on" notices, newest first. */
  pendingRevisionNotices(): { id: string; kind: "claim" | "understanding"; statement: string; at: number }[] {
    return [...this.revisionNotices].sort((a, b) => b.at - a.at);
  }
  /** Dismiss a revision notice once the owner has seen it. */
  dismissRevisionNotice(id: string): void {
    this.revisionNotices = this.revisionNotices.filter((n) => n.id !== id);
    this.refreshState();
  }
  /** Coalesce frequent autonomous-research persists into one write per window. */
  private schedulePersistAeon(): void {
    if (this.aeonPersistTimer) return;
    this.aeonPersistTimer = setTimeout(() => {
      this.aeonPersistTimer = undefined;
      void this.persistAeon();
    }, 15_000);
  }
  /** Turn Aeon's autonomous research loop on/off (owner control). Persisted. */
  async setAutonomousResearch(on: boolean): Promise<void> {
    this.researchScheduler?.setEnabled(on);
    await this.memory.remember("research:autonomous", on);
    this.refreshState();
  }
  autonomousResearchStatus(): ResearchSchedulerStatus | undefined {
    return this.researchScheduler?.status();
  }

  // --- The Sentinel: continuous self-monitoring ---
  sentinelAvailable(): boolean {
    return this.sentinel !== undefined;
  }
  sentinelStatus(): SentinelStatus | undefined {
    return this.sentinel?.status();
  }
  /** Start the always-on monitoring loop (owner-gated at the UI). Persisted. */
  startSentinel(): void {
    if (!this.sentinel || this.sentinel.isRunning) return;
    this.sentinel.setRunning(true);
    void this.memory.setPref("sentinelEnabled", true);
    const tick = () => void this.sentinel!.tick();
    this.sentinelTimer = setInterval(tick, this.sentinelIntervalMs);
    tick(); // begin immediately, don't wait a full interval
    this.logger.info("sentinel.started", { intervalMs: this.sentinelIntervalMs });
  }
  stopSentinel(): void {
    if (!this.sentinel) return;
    this.sentinel.setRunning(false);
    if (this.sentinelTimer) clearInterval(this.sentinelTimer);
    this.sentinelTimer = undefined;
    void this.memory.setPref("sentinelEnabled", false);
    this.logger.info("sentinel.stopped", {});
  }

  /**
   * A fresh regression the Sentinel detected. Always surfaced (event + log). If
   * the owner has enabled full-auto repair (and self-modification is on), hand it
   * to AutoRepair: the model proposes a fix, the rigor gauntlet decides if it
   * ships. Serialized via `repairing` so overlapping regressions don't stack
   * concurrent self-modifications.
   */
  /**
   * In-process RUNTIME health checks — no source tree required, so they give the
   * Sentinel something real to monitor in an installed build (not just source
   * checks that skip). Each returns a CheckResult so it slots into the Sentinel's
   * existing rotation. Failures are surfaced as health/status, NOT sent to code
   * self-repair (see onSentinelIssue).
   */
  private async runHealthCheck(check: RuntimeCheck): Promise<CheckResult> {
    const started = now();
    const done = (ok: boolean, output: string): CheckResult => ({
      check,
      ok,
      exitCode: ok ? 0 : 1,
      output,
      timedOut: false,
      durationMs: now() - started,
    });
    try {
      switch (check) {
        case "provider": {
          let ready = false;
          try {
            ready = this.providers.active().isReady();
          } catch {
            ready = false;
          }
          return done(ready, ready ? `provider ${this.providers.active().info.label} ready` : "model provider not ready");
        }
        case "storage": {
          const key = "meta:health:probe";
          const token = `probe-${now()}`;
          await this.storage.set(key, token);
          const back = await this.storage.get<string>(key);
          await this.storage.delete(key);
          const ok = back === token;
          return done(ok, ok ? "store read/write OK" : "store round-trip failed");
        }
        case "vault": {
          if (!this.aeon) return done(true, "vault not initialized (no embedder) — n/a");
          const c = this.aeon.vaultCounts();
          const ok = !!c && c.claims >= 0 && c.sources >= 0;
          return done(ok, ok ? `vault ${c.claims} claims · ${c.sources} sources` : "vault counts invalid");
        }
        case "memory": {
          // Responsive if a preference read round-trips without throwing.
          await this.memory.getPref("__health__", null);
          return done(true, "memory responsive");
        }
      }
    } catch (e) {
      return done(false, `${check} check threw: ${String(e)}`);
    }
  }

  /** Run every runtime health check once and report results (diagnostics + Guardians). */
  async healthChecks(): Promise<{ check: RuntimeCheck; ok: boolean; detail: string }[]> {
    const out: { check: RuntimeCheck; ok: boolean; detail: string }[] = [];
    for (const c of RUNTIME_CHECKS) {
      const r = await this.runHealthCheck(c);
      out.push({ check: c, ok: r.ok, detail: r.output });
    }
    return out;
  }

  private async onSentinelIssue(issue: DetectedIssue): Promise<void> {
    this.logger.warn("sentinel.regression", { check: issue.check, at: issue.at });
    // Runtime health failures (provider down, disk, etc.) are monitoring signals,
    // NOT code regressions — they must never trigger source self-repair.
    if (isRuntimeCheck(issue.check)) return;
    if (!this.autoRepairEnabled || !this.autoRepair || this.repairing) return;
    // Safeguard: only auto-repair Sable's OWN committed, settled state. If the
    // working tree has uncommitted changes, a human is editing — Sable must never
    // "fix" or ship someone's work-in-progress. Fail-safe: repair only when the
    // tree is CONFIRMED clean (unknown/error counts as not-clean).
    if (!(await this.workingTreeClean())) {
      this.logger.info("autorepair.skipped", { reason: "uncommitted-changes", check: issue.check });
      this.events.emit("STATE_CHANGED", { autoRepairSkipped: "uncommitted-changes", check: issue.check });
      return;
    }
    this.repairing = true;
    void this.autoRepair
      .repair(issue)
      .then(async (res) => {
        this.logger.info("autorepair.result", { check: res.check, status: res.status, recurring: res.recurring });
        if (res.status === "deployed") {
          await this.memory.remember("regression:snapshot", this.regressionMemory.snapshot());
        }
      })
      .catch(() => {})
      .finally(() => { this.repairing = false; });
  }

  /** The Forge's record of past repairs (recurring regressions flagged). */
  listRegressions(): FixRecord[] {
    return this.regressionMemory.list();
  }

  /** True only when the working tree is confirmed to have no uncommitted changes. */
  private async workingTreeClean(): Promise<boolean> {
    try {
      const g = await this.forge?.gitInfo?.({ limit: 1 });
      return g?.clean === true;
    } catch {
      return false;
    }
  }

  /** Enable/disable full-auto repair (owner-gated at the UI). Persisted. */
  async setAutoRepair(on: boolean): Promise<void> {
    this.autoRepairEnabled = on;
    await this.memory.setPref("autoRepairEnabled", on);
    this.events.emit("STATE_CHANGED", { autoRepair: on });
  }
  isAutoRepairEnabled(): boolean {
    return this.autoRepairEnabled;
  }

  /**
   * Strong-model warm-up. Off by default — preloading the heavier "strong" model on startup
   * costs GPU memory whether or not a complex request comes, so it's meant for when the owner
   * has a capable GPU. When on, the strong model is loaded once at startup (and kept warm via
   * keep_alive), so even the FIRST complex turn skips the multi-GB cold-load. The owner can
   * flip this anytime (it's surfaced in Systems). Persisted.
   */
  async setModelWarmup(on: boolean): Promise<void> {
    this.warmModelEnabled = on;
    await this.memory.setPref("warmModelEnabled", on);
    this.events.emit("STATE_CHANGED", { modelWarmup: on });
    if (on) void this.warmStrongModel();
  }
  isModelWarmupEnabled(): boolean {
    return this.warmModelEnabled;
  }
  /** Preload the strong model into memory with a minimal request (kept warm by keep_alive). */
  private async warmStrongModel(): Promise<void> {
    try {
      const provider = this.providers.active();
      const model = provider.preferredModel?.("strong");
      if (!model || !provider.isReady()) return;
      await provider.complete({ messages: [{ role: "user", content: "ok" }], model, maxTokens: 1 });
      this.logger.info("sable.model_warmed", { model });
    } catch (e) {
      this.logger.warn("sable.model_warm_failed", { error: String(e) });
    }
  }

  /**
   * Model-driven fix generation for a detected regression. Reads the implicated
   * source (source files first, not the test), asks the active model for the
   * corrected full file content(s) as JSON, and returns them as edits. Defensive:
   * returns null on any failure so a bad/absent model never breaks the loop.
   */
  private async proposeRepairEdits(issue: DetectedIssue): Promise<SelfEdit[] | null> {
    if (!this.forge?.readSource) return null;
    const provider = this.providers.active();
    if (!provider.isReady()) return null;

    const refs = primarySuspects(extractReferences(issue.output))
      .filter((r) => !r.isTest)
      .slice(0, 2);
    if (refs.length === 0) return null;

    const files: { path: string; content: string }[] = [];
    for (const r of refs) {
      try {
        const src = await this.forge.readSource(r.path);
        files.push({ path: src.path, content: src.content });
      } catch {
        /* skip unreadable */
      }
    }
    if (files.length === 0) return null;

    const system =
      "You are Sable's self-repair engine. A validation check has failed. Fix the ROOT CAUSE with the " +
      "smallest change. Respond with ONLY a JSON array of the files you are changing, each as " +
      '{"path": "<repo-relative path>", "content": "<the ENTIRE corrected file>"}. No prose, no markdown fences.';
    const user =
      `Failed check: ${issue.check}\n\nOutput:\n${issue.output}\n\n` +
      files.map((f) => `--- ${f.path} ---\n${f.content}`).join("\n\n") +
      `\n\nReturn the corrected file(s) as the JSON array described.`;

    try {
      const res = await provider.complete({ messages: [{ role: "user", content: user }], system, temperature: 0.1 });
      const edits = this.parseRepairEdits(res.content, new Set(files.map((f) => f.path)));
      return edits.length ? edits : null;
    } catch {
      return null;
    }
  }

  /** Parse a model response into safe edits: only files it was shown, non-empty. */
  private parseRepairEdits(text: string, allowed: Set<string>): SelfEdit[] {
    const m = text.match(/\[[\s\S]*\]/); // first JSON array in the response
    if (!m) return [];
    let arr: unknown;
    try {
      arr = JSON.parse(m[0]);
    } catch {
      return [];
    }
    if (!Array.isArray(arr)) return [];
    const out: SelfEdit[] = [];
    for (const item of arr) {
      const path = (item as { path?: unknown }).path;
      const content = (item as { content?: unknown }).content;
      if (typeof path === "string" && typeof content === "string" && content.trim() && allowed.has(path)) {
        out.push({ path, kind: "modify", content });
      }
    }
    return out;
  }

  /** The owner's single public identity statement (the only shareable fact). */
  async getPublicBio(): Promise<string> {
    return this.memory.getPref("ownerPublicBio", this.defaultPublicBio());
  }
  private defaultPublicBio(): string {
    const name = this.creatorName ?? "the owner";
    return `You are ${name}, the creator and principal behind Sable, an AI platform designed to assist you locally and privately.`;
  }
  /** Set the public statement — owner-only. */
  async setPublicBio(text: string): Promise<void> {
    this.identity.requireOwner();
    this.publicBio = text.trim();
    await this.memory.setPref("ownerPublicBio", this.publicBio);
    this.logger.info("sable.public_bio_set", {});
  }

  private async refreshActiveProfile(): Promise<void> {
    const p = await this.profiles.active();
    if (p) this.activeProfile = { id: p.id, displayName: p.displayName, isOwner: p.isOwner };
  }

  // ---- Identity & ownership (see docs/OWNERSHIP.md) ----
  isInitialized(): Promise<boolean> {
    return this.identity.isInitialized();
  }

  /**
   * Version surface for the update system: the app (code) version and the on-disk
   * data-schema version are independent lines. `dataAheadOfApp` flags the danger
   * case — a store written by a newer app than this binary — which the host uses
   * to refuse a data-losing downgrade.
   */
  versionInfo(): { app: string; schema: number; schemaApplied: number[]; dataAheadOfApp: boolean } {
    return {
      app: SABLE_VERSION,
      schema: SCHEMA_VERSION,
      schemaApplied: this.schemaState.applied,
      dataAheadOfApp: this.schemaState.ahead,
    };
  }
  async initializeOwner(input: InitializeInput): Promise<{ recoveryCode: string }> {
    const result = await this.identity.initialize(input);
    this.creatorName = await this.identity.creatorName();
    if (this.creatorName) await this.profiles.syncOwner(this.creatorName);
    await this.refreshActiveProfile();
    this.publicBio = await this.getPublicBio();
    this.refreshState();
    return result;
  }
  verifyOwner(credential: string): Promise<boolean> {
    return this.identity.verifyOwner(credential);
  }
  ownerAuthenticated(): boolean {
    return this.identity.ownerAuthenticated();
  }
  lockOwner(): void {
    this.identity.endSession();
  }
  identitySummary(): Promise<IdentitySummary> {
    return this.identity.summary();
  }
  recoverOwner(recoveryCode: string, newCredential: string): Promise<boolean> {
    return this.identity.recover(recoveryCode, newCredential);
  }
  transferOwnership(currentCredential: string, next: InitializeInput) {
    return this.identity.transferOwnership(currentCredential, next);
  }
  /** Encrypted identity backup for the owner to save to a file (no plaintext secret). */
  exportIdentity(): Promise<unknown> {
    return this.identity.exportState();
  }
  /** Restore ownership from a backup on a fresh install; re-seats records + refreshes profiles. */
  async importIdentity(raw: unknown): Promise<boolean> {
    const ok = await this.identity.importState(raw);
    if (ok) {
      this.creatorName = await this.identity.creatorName();
      if (this.creatorName) await this.profiles.syncOwner(this.creatorName);
      await this.refreshActiveProfile();
      this.publicBio = await this.getPublicBio();
      this.refreshState();
    }
    return ok;
  }

  /**
   * Full data backup: identity + conversations + long-term/Aeon memory + prefs +
   * profiles + voice — everything under Sable's namespace, in one versioned
   * envelope. Like {@link exportIdentity}, the private key inside stays encrypted;
   * the backup carries NO plaintext secret. Machine-local ephemera (start-failure
   * counters, window placement) live outside the namespace and are excluded, so a
   * restore never drags one machine's quirks onto another.
   */
  async exportBackup(): Promise<SableBackup> {
    const keys = await this.storage.keys();
    const data: Record<string, unknown> = {};
    for (const k of keys) {
      const v = await this.storage.get(k);
      if (v !== undefined) data[k] = v;
    }
    const fingerprint = (await this.identity.exportState() as { owner?: { fingerprint?: string } } | null)?.owner?.fingerprint;
    return {
      format: "sable-full-backup",
      version: 1,
      exportedAt: new Date().toISOString(),
      keyCount: Object.keys(data).length,
      ...(fingerprint ? { ownerFingerprint: fingerprint } : {}),
      data,
    };
  }

  /**
   * Restore a full backup onto a FRESH install. Mirrors {@link importIdentity}'s
   * safety rule: refused when an owner already exists here, so a live install is
   * never silently overwritten. Writes every key, then re-seats the in-memory
   * identity/profile state. Grants NO session — the owner still verifies with
   * their credential afterward. Caller should reload the app so all subsystems
   * re-read the restored store.
   */
  async importBackup(raw: unknown): Promise<{ ok: boolean; reason?: string }> {
    if (!isSableBackup(raw)) return { ok: false, reason: "Not a valid Sable backup file." };
    if (raw.version > 1) return { ok: false, reason: "This backup was made by a newer version of Sable." };
    if (await this.identity.isInitialized()) {
      return { ok: false, reason: "An owner already exists on this install. Restore only works on a fresh or reset install." };
    }
    try {
      // Identity goes through importState so it is shape-validated AND the
      // manager's cache is seated (a raw storage.set would leave the cache stale).
      const idState = (raw.data as Record<string, unknown>)["identity:state"];
      if (idState !== undefined) {
        const idOk = await this.identity.importState(idState);
        if (!idOk) return { ok: false, reason: "The identity inside this backup was rejected." };
      }
      for (const [k, v] of Object.entries(raw.data)) {
        if (k === "identity:state") continue; // already restored via importState
        await this.storage.set(k, v);
      }
    } catch (e) {
      this.logger.error("sable.import_backup_failed", { error: String(e) });
      return { ok: false, reason: "Failed to write the backup to storage." };
    }
    // Re-seat identity-derived in-memory state (profiles, bio) from the restored
    // store. Full subsystem rehydration (Aeon snapshot, memory) happens when the
    // caller reloads the app and a fresh SableCore re-runs init() over the store.
    this.creatorName = await this.identity.creatorName();
    if (this.creatorName) await this.profiles.syncOwner(this.creatorName);
    await this.refreshActiveProfile();
    this.publicBio = await this.getPublicBio();
    this.refreshState();
    this.logger.info("sable.backup_restored", { keys: Object.keys(raw.data).length });
    return { ok: true };
  }

  // --- Profiles (multi-user) ---
  listProfiles(): Promise<Profile[]> {
    return this.profiles.list();
  }
  getActiveProfile(): ActiveProfileInfo {
    return this.activeProfile;
  }
  async createProfile(displayName: string, guest = false): Promise<Profile> {
    // Only the owner may add profiles.
    this.identity.requireOwner();
    const p = await this.profiles.create(displayName, guest ? Role.GUEST : Role.USER);
    this.events.emit("STATE_CHANGED", { profileCreated: p.id });
    return p;
  }
  async removeProfile(id: string): Promise<boolean> {
    this.identity.requireOwner();
    if (id === OWNER_PROFILE_ID) return false;
    await this.memory.clearMemories(id); // a removed profile's memory goes with it
    const ok = await this.profiles.remove(id);
    await this.refreshActiveProfile();
    return ok;
  }
  /**
   * Switch the active profile. Activating the OWNER profile requires an
   * authenticated owner session — no one reaches owner context without the key.
   */
  async switchProfile(id: string): Promise<boolean> {
    const target = await this.profiles.get(id);
    if (!target) return false;
    if (target.isOwner && !this.identity.ownerAuthenticated()) return false;
    await this.profiles.setActive(id);
    await this.refreshActiveProfile();
    this.logger.info("sable.profile_switched", { profile: id });
    return true;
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
    if (this.schedulerTimer) clearInterval(this.schedulerTimer);
    if (this.sentinelTimer) clearInterval(this.sentinelTimer);
    if (this.researchTimer) clearInterval(this.researchTimer);
    if (this.aeonPersistTimer2) clearInterval(this.aeonPersistTimer2);
    if (this.aeonPersistTimer) {
      clearTimeout(this.aeonPersistTimer);
      void this.persistAeon(); // flush any pending research state on shutdown
    }
    this.schedulerTimer = undefined;
    this.sentinelTimer = undefined;
    this.researchTimer = undefined;
    this.aeonPersistTimer = undefined;
    this.logger.info("sable.shutdown", {});
  }

  // --- Conversations ---
  createConversation(): Promise<Conversation> {
    return this.memory.create();
  }
  listConversations(): Promise<Conversation[]> {
    return this.memory.list();
  }
  /** Search across conversations by message content. */
  searchConversations(query: string, limit?: number): Promise<ConversationHit[]> {
    return this.memory.searchConversations(query, limit);
  }
  /** Export one conversation as Markdown. */
  async exportConversationMarkdown(conversationId: string): Promise<string | null> {
    const conv = await this.memory.get(conversationId);
    if (!conv) return null;
    return conversationToMarkdown(conv, await this.memory.messages(conversationId));
  }
  /** A complete, portable snapshot of the owner's data (secrets excluded). */
  async exportAllData(): Promise<DataExport> {
    const convs = await this.memory.list();
    const conversations = await Promise.all(
      convs.map(async (conversation) => ({ conversation, messages: await this.memory.messages(conversation.id) })),
    );
    const memories = await this.memory.listMemories({ profileId: this.activeProfile.id });
    return buildDataExport(conversations, memories);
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
  /**
   * Detect a "new topic" hard-reset (voice or text): the user wants the former thread
   * forgotten. "Branch off" is deliberately NOT matched — carrying context forward is
   * already the default, so a soft fork needs no reset. Matches intent variants at the
   * start of the utterance and returns any trailing text as the new opening message.
   */
  private detectTopicReset(text: string): { reset: boolean; rest: string } {
    const t = text.trim();
    const m = t.match(
      /^\s*(?:let'?s\s+)?(?:start\s+(?:a\s+)?(?:new|fresh)\s+(?:topic|conversation|subject|thread)|(?:new|fresh|different|change(?:\s+the)?)\s+(?:topic|subject|conversation|thread)|clean\s+slate|start\s+over|forget\s+(?:that|it|all\s+that|everything)(?:\s+for\s+now)?)\b[\s,.:;!?-]*/i,
    );
    if (!m) return { reset: false, rest: t };
    return { reset: true, rest: t.slice(m[0].length).trim() };
  }

  /** Detect the owner asking to flip the strong-model warm-up by voice/chat. */
  private detectModelWarmupCommand(text: string): "on" | "off" | null {
    const t = text.trim().toLowerCase();
    if (!/\b(model\s*)?(warm[\s-]?up|warm the (strong )?model|pre[\s-]?load(ing)? (the )?(strong )?model)\b/.test(t)) return null;
    if (/\b(on|enable|activate|turn on|start|use)\b/.test(t)) return "on";
    if (/\b(off|disable|deactivate|turn off|stop)\b/.test(t)) return "off";
    return null;
  }

  /** A canned assistant reply that bypasses the model (for in-core commands). */
  private async cannedReply(conversationId: string, userText: string, replyText: string): Promise<Message> {
    await this.memory.append({ id: createId("msg"), conversationId, role: "user", content: userText, createdAt: now() });
    const assistant: Message = { id: createId("msg"), conversationId, role: "assistant", content: replyText, createdAt: now(), metadata: { agent: "admin" } };
    await this.memory.append(assistant);
    this.refreshState();
    return assistant;
  }

  /** Explicit hard reset of a conversation's working context (for a UI "new topic" button).
   *  Anchors on the last existing message's id so the former thread is dropped cleanly. */
  async startNewTopic(conversationId: string): Promise<void> {
    const msgs = await this.memory.messages(conversationId);
    const lastId = msgs[msgs.length - 1]?.id;
    if (lastId) this.topicBoundaries.set(conversationId, lastId);
  }

  async sendMessage(
    conversationId: string,
    text: string,
    signal?: AbortSignal,
    images?: string[],
  ): Promise<Message> {
    // Owner admin commands are handled in-core and never reach the model.
    const admin = parseAdminCommand(text);
    if (admin.isAdmin) return this.handleAdmin(conversationId, text, admin);

    // Owner can flip the strong-model warm-up just by asking (voice or chat).
    if (this.activeProfile.isOwner) {
      const warm = this.detectModelWarmupCommand(text);
      if (warm !== null) {
        await this.setModelWarmup(warm === "on");
        return this.cannedReply(
          conversationId,
          text,
          warm === "on"
            ? "Model warm-up is on — I'll preload the strong model at startup so even the first complex turn skips the cold-load. It uses more GPU memory, so switch it off if things get tight. It's noted in Systems."
            : "Model warm-up is off. The strong model loads on demand, so the first complex turn each session waits on it. You can turn it back on anytime.",
        );
      }
    }

    // Conversational focus commands (voice + text). "New topic" hard-resets the working
    // context so the former thread — and any stale aside like a blocked-research mention —
    // is forgotten. "Branch off" is the DEFAULT (context carries), so it needs no reset.
    const topic = this.detectTopicReset(text);
    if (topic.reset) {
      await this.startNewTopic(conversationId);
      // If nothing followed "new topic", let Sable open the fresh thread herself.
      text = topic.rest || "Let's start on a new topic. Ask me what I'd like to explore.";
    }

    // Mark the turn in flight so autonomous research yields the model to Sable.
    this.turnInFlight = true;
    let reply: Message;
    try {
      reply = await this.orchestrator.runTurn(conversationId, text, signal, images);
    } finally {
      this.turnInFlight = false;
    }
    this.refreshState();
    // Learn from the exchange (scoped to the active profile) without blocking.
    if (this.learnEnabled && !reply.metadata?.error) {
      void this.reflector.reflect(text, reply.content, reply.id, this.activeProfile.id).catch(() => {});
    }
    // Brother→sister loop: if the owner asked a genuine knowledge question that Aeon
    // hasn't studied, Sable hands the GAP to him to research — her questions become
    // his curiosity. Background, deduped; never blocks the reply.
    if (!reply.metadata?.error && this.activeProfile.isOwner) {
      void this.maybeHandGapToAeon(text);
    }
    return reply;
  }

  /**
   * When Sable can't answer well from what Aeon knows, she asks him to go learn it. The
   * ROUTER decides on confidence + freshness (not just similarity): dispatch research for a
   * genuine GAP or clearly STALE knowledge; leave merely-weak-but-fresh knowledge to Aeon's
   * autonomous understanding-gap drive (and Sable's own hedged answer). Recall is free, so
   * this only ever spends the web-research budget when it's actually warranted.
   */
  private async maybeHandGapToAeon(text: string): Promise<void> {
    if (!this.aeonClient || !this.knowledgeRouter) return;
    const q = text.trim().replace(/\s+/g, " ");
    if (q.length < 12 || q.length > 300) return;
    // Only genuine knowledge questions — not commands or chit-chat.
    const knowledgeLike = /\?\s*$/.test(q) || /^(what|how|why|who|when|where|which|explain|describe|tell me|is |are |does |do |can )/i.test(q);
    if (!knowledgeLike) return;
    try {
      if (this.aeonClient.hasQueued(q)) return; // already on it
      const route = await this.knowledgeRouter.route(q);
      if (route.decision === "answer") return; // Aeon already knows it, fresh + confident
      // Research a real gap or a stale-but-known answer; skip merely-weak-but-fresh
      // (the autonomous understanding-gap drive deepens that without owner prompting).
      const gapOrStale = route.hits.length === 0 || route.hits.some((h) => h.stale);
      if (!gapOrStale) return;
      this.aeonClient.dispatchResearch({
        objective: `From a conversation with the owner — ${route.reason}.`,
        question: q,
        origin: "sable",
        priority: 5,
        depth: 3,
      });
      this.history.record("sable", "notable", `I asked Aeon to research something (${route.reason}): "${q.slice(0, 80)}".`);
      void this.persistAeon();
      void this.persistHistory();
    } catch {
      /* never disturb the turn */
    }
  }

  /** The active profile's own memory (most recent first). Each user sees theirs. */
  listMemories(profileId?: string): Promise<MemoryEntry[]> {
    return this.memory.listMemories({ profileId: profileId ?? this.activeProfile.id });
  }

  /** Tool metacognition — per-tool success/failure when chosen (worst first). Informs future
   *  tool-selection and, when the owner reviews it, Forge self-improvement proposals. */
  toolReliability(): { name: string; ok: number; fail: number; failRate: number }[] {
    return this.tools.reliability();
  }

  /** Registered tools, for the Tools view. */
  listTools(): { name: string; description: string; permissions: string[] }[] {
    return this.tools.list().map((t) => ({
      name: t.name,
      description: t.description,
      permissions: t.permissions.map((p) => String(p)),
    }));
  }

  /** Registered agents, for the Agents view. */
  listAgents(): { id: string; name: string; description: string; capabilities: string[] }[] {
    return this.agents.list().map((a) => ({
      id: a.id,
      name: a.name,
      description: a.description,
      capabilities: a.capabilities,
    }));
  }

  /** Recent tasks, for the Tasks view. */
  listTasks() {
    return this.tasks.list();
  }

  /** The loaded skill/persona catalog, for the Skills view. */
  listSkills(): Skill[] {
    return this.skills.list();
  }

  /** Correct memory for the active profile — owner-only, via an admin command. */
  async forgetMemory(text: string): Promise<boolean> {
    const removed = await this.memory.forgetMemory(text, this.activeProfile.id);
    if (removed) this.logger.info("memory.forgot", {});
    return removed;
  }

  async clearMemories(): Promise<void> {
    await this.memory.clearMemories(this.activeProfile.id);
    this.logger.info("memory.cleared", {});
  }

  /** Execute a parsed admin command and return a system confirmation message. */
  private async handleAdmin(
    conversationId: string,
    rawText: string,
    cmd: AdminCommand,
  ): Promise<Message> {
    const userMsg: Message = {
      id: createId("msg"),
      conversationId,
      role: "user",
      content: rawText,
      createdAt: now(),
    };
    await this.memory.append(userMsg);

    let reply: string;
    if (!this.identity.ownerAuthenticated()) {
      reply =
        "🔒 Owner authentication required. Unlock in System → Identity with your owner credential, then run this command again.";
      this.logger.warn("admin.unauthenticated", { action: cmd.action });
    } else {
      this.identity.requireOwner(); // extends the owner session
      reply = await this.runAdminAction(cmd);
      this.logger.info("admin.executed", { action: cmd.action });
    }

    const assistantMsg: Message = {
      id: createId("msg"),
      conversationId,
      role: "assistant",
      content: reply,
      createdAt: now(),
      metadata: { agent: "admin" },
    };
    await this.memory.append(assistantMsg);
    this.refreshState();
    return assistantMsg;
  }

  private async runAdminAction(cmd: AdminCommand): Promise<string> {
    switch (cmd.action) {
      case "forget": {
        if (!cmd.args) return "Usage: /admin <key> forget <memory text>";
        const ok = await this.forgetMemory(cmd.args);
        return ok ? `🗑️ Forgotten: "${cmd.args}"` : `No stored memory matched "${cmd.args}".`;
      }
      case "remember": {
        if (!cmd.args) return "Usage: /admin remember [category] <text>";
        const added = await this.memory.addMemory(cmd.args, {
          category: cmd.category ?? "fact",
          profileId: this.activeProfile.id,
          visibility: classifyVisibility(cmd.args),
          source: "admin",
        });
        return added
          ? `🧠 Remembered${cmd.category ? ` (${cmd.category})` : ""}: "${cmd.args}"`
          : `Already known: "${cmd.args}".`;
      }
      case "wipe": {
        const count = await this.memory.memoryCount({ profileId: this.activeProfile.id });
        await this.clearMemories();
        return `🧹 Wiped ${this.activeProfile.displayName}'s learned memory (${count} ${count === 1 ? "entry" : "entries"} removed). Identity and creator are unaffected.`;
      }
      case "list": {
        const entries = await this.memory.listMemories({ profileId: this.activeProfile.id });
        if (entries.length === 0) return "No learned memory yet.";
        const lines = entries.map((e) => `• [${e.category}·${e.visibility}] ${e.text}`).join("\n");
        return `🧠 Learned memory for ${this.activeProfile.displayName} (${entries.length}):\n${lines}`;
      }
      case "selfmod": {
        if (!this.selfModify?.setEnabled || !this.selfModify?.isEnabled) {
          return "Self-modification is unavailable in this environment (desktop app only).";
        }
        const arg = cmd.args.trim().toLowerCase();
        if (arg === "on" || arg === "enable") {
          const on = await this.selfModify.setEnabled(true);
          return on
            ? "🔧 Self-modification ENABLED. Open-tier changes now apply autonomously (validated on an isolated branch); protected changes still require your approval. Turn off with /admin <key> selfmod off."
            : "Could not enable self-modification.";
        }
        if (arg === "off" || arg === "disable") {
          await this.selfModify.setEnabled(false);
          return "🔒 Self-modification DISABLED. Sable will not change its own code until you enable it again.";
        }
        const enabled = await this.selfModify.isEnabled();
        return `Self-modification is currently ${enabled ? "ENABLED" : "DISABLED"}. Use /admin <key> selfmod on|off to change it.`;
      }
      case "deploy": {
        if (!this.selfModify?.deploy) {
          return "Deploy is unavailable in this environment (desktop app only).";
        }
        const branch = cmd.args.trim();
        if (!branch) return "Usage: /admin <key> deploy <branch>  (e.g. a forge/… branch from a validated self-fix)";
        const res = await this.selfModify.deploy(branch);
        const mark = res.status === "deployed" ? "🚀" : res.status === "rolled-back" ? "↩️" : "⚠️";
        return `${mark} Deploy ${res.status}: ${res.detail}`;
      }
      case "help":
      default:
        return [
          "Admin commands (owner only):",
          "• /admin <key> list — show learned memory",
          "• /admin <key> forget <text> — remove one memory",
          "• /admin <key> remember [category] <text> — add a memory",
          "• /admin <key> wipe memory — erase all learned memory",
          "• /admin <key> selfmod on|off|status — master switch for self-modification",
          "• /admin <key> deploy <branch> — promote a validated self-fix branch (health-checked)",
          "Sable never forgets or rewrites itself on its own; only these commands change that.",
        ].join("\n");
    }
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
        // "Learned" reflects the active profile — each user's own memory.
        facts: await this.memory.memoryCount({ profileId: this.activeProfile.id }),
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
