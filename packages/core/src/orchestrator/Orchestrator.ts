import type { Message } from "@sable/shared";
import { createId, now } from "@sable/shared";
import type { EventBus } from "../events/EventBus.js";
import type { Logger } from "../logging/Logger.js";
import type { MemorySystem } from "../memory/MemorySystem.js";
import type { ContextManager } from "../context/ContextManager.js";
import type { AgentRegistry } from "../agents/AgentRegistry.js";
import type { ProviderRegistry } from "../models/ProviderRegistry.js";
import type { ToolRegistry } from "../tools/ToolRegistry.js";
import type { TaskManager } from "../tasks/TaskManager.js";
import type { SkillRegistry } from "../skills/SkillRegistry.js";
import { classifyError } from "../infrastructure/errors.js";
import { classifyTurn, cognitiveDirective } from "./CognitiveRouter.js";

/** A retrieved document passage, ranked by semantic relevance to the query. */
export interface RetrievedPassage {
  text: string;
  source?: string;
  docId: string;
  score: number;
}

export interface OrchestratorDeps {
  events: EventBus;
  logger: Logger;
  memory: MemorySystem;
  context: ContextManager;
  agents: AgentRegistry;
  providers: ProviderRegistry;
  tools: ToolRegistry;
  tasks: TaskManager;
  skills: SkillRegistry;
  /**
   * Optional RAG seam: retrieve the passages from the user's own documents most
   * relevant to the turn. When present, the Orchestrator grounds every answer in
   * them automatically (with numbered citations) — no tool call required. Absent
   * (or empty result) → the turn proceeds exactly as before. Kept as a plain
   * function so the Orchestrator never depends on the KnowledgeBase directly.
   */
  retrieve?: (query: string) => Promise<RetrievedPassage[]>;
}

/**
 * Only inject passages at least this semantically close to the query. Below it,
 * a "match" is almost certainly noise from an unrelated document, and grounding
 * on noise is worse than not grounding at all. Tuned for nomic-embed-text cosine
 * scores, where genuinely on-topic passages land comfortably above this floor.
 */
const RAG_MIN_SCORE = 0.4;
/** Cap the grounding block so retrieval can't crowd out conversation/context. */
const RAG_MAX_PASSAGES = 4;
const RAG_MAX_CHARS_PER_PASSAGE = 700;

/**
 * The pipeline from a user message to a Sable response:
 *
 *   USER_MESSAGE → context/memory → agent → model provider → tools → response
 *
 * Each stage emits events and every failure is isolated: a provider or tool
 * error becomes a graceful assistant message, never a crash.
 */
export class Orchestrator {
  constructor(private readonly d: OrchestratorDeps) {}

  async runTurn(conversationId: string, text: string, signal?: AbortSignal, images?: string[]): Promise<Message> {
    const traceId = createId("trace");
    const label = text.replace(/\s+/g, " ").trim().slice(0, 60) || "Task";
    const task = this.d.tasks.create(label, traceId);

    const userMessage: Message = {
      id: createId("msg"),
      conversationId,
      role: "user",
      content: text,
      createdAt: now(),
    };
    await this.d.memory.append(userMessage);
    this.d.events.emit("USER_MESSAGE", { conversationId, text }, traceId);

    try {
      const request = await this.d.context.build(conversationId, traceId);
      // Attach any images to the current user turn so a multimodal model can see
      // them (e.g. a screenshot). The last user message is this turn's message.
      if (images?.length) {
        for (let i = request.messages.length - 1; i >= 0; i--) {
          if (request.messages[i]!.role === "user") {
            request.messages[i] = { ...request.messages[i]!, images };
            break;
          }
        }
      }
      this.d.events.emit("MEMORY_RETRIEVED", { count: request.messages.length }, traceId);

      // Sources whose passages grounded this turn — surfaced on the reply so the
      // UI can show provenance.
      let knowledgeSources: string[] = [];

      // Pull in any relevant skills/personas and inject their instructions.
      const matched = this.d.skills.match(text);
      const appliedSkills = matched.map((s) => s.name);
      if (matched.length > 0) {
        request.system = [request.system, ...matched.map((s) => `# Skill: ${s.name}\n${s.instructions}`)]
          .filter(Boolean)
          .join("\n\n");
        this.d.events.emit("SKILL_APPLIED", { skills: appliedSkills }, traceId);
      }

      // Automatic retrieval augmentation: ground the answer in the user's own
      // documents, with numbered citations, before the model ever runs. This is
      // RAG made ambient — the model doesn't have to decide to search; the most
      // relevant passages are simply present. Isolated in its own try/catch so a
      // retrieval hiccup can never break a turn.
      if (this.d.retrieve) {
        try {
          const hits = (await this.d.retrieve(text))
            .filter((p) => p.score >= RAG_MIN_SCORE)
            .slice(0, RAG_MAX_PASSAGES);
          if (hits.length > 0) {
            const block = hits
              .map((p, i) => {
                const src = p.source ?? p.docId;
                const body = p.text.length > RAG_MAX_CHARS_PER_PASSAGE
                  ? p.text.slice(0, RAG_MAX_CHARS_PER_PASSAGE) + "…"
                  : p.text;
                return `[${i + 1}] (${src})\n${body}`;
              })
              .join("\n\n");
            request.system = [
              request.system,
              "# Knowledge (from the owner's documents and Aeon's prior research)\n" +
                "The passages below were retrieved from the owner's private, on-device knowledge — their " +
                "ingested documents and what Aeon has already researched and verified — because they appear " +
                "relevant to this turn. Prefer answering from this accumulated knowledge instead of guessing " +
                "or re-deriving. When you use one, cite it inline by its number, e.g. [1]. If they don't " +
                "actually answer the question, ignore them and say so rather than forcing a fit — never " +
                "fabricate a citation. Some items carry Aeon's belief level and confidence in brackets — " +
                "REFLECT that strength: state well-supported facts plainly, and if a conclusion depends on a " +
                "low-confidence, uncertain, or disputed item, say so rather than smoothing it into certainty.\n\n" +
                block,
            ]
              .filter(Boolean)
              .join("\n\n");
            // De-duplicate sources (several passages can share one document).
            knowledgeSources = [...new Set(hits.map((h) => h.source ?? h.docId))];
            this.d.events.emit(
              "KNOWLEDGE_RETRIEVED",
              { count: hits.length, sources: knowledgeSources },
              traceId,
            );
          }
        } catch (e) {
          this.d.logger.warn("orchestrator.retrieve_failed", {
            error: e instanceof Error ? e.message : String(e),
          });
        }
      }

      const provider = this.d.providers.active();
      const agent = this.d.agents.select(text);

      // COGNITIVE ROUTING — establish this turn's behavioral contract in the architecture,
      // not by hoping a small model infers it. Deterministic, no model call.
      const plan = classifyTurn(text);
      // Route depth: a stronger local model for moderate/complex/initiative turns, when the
      // provider offers one and it's installed (else it safely falls back).
      const routedModel = provider.preferredModel?.(plan.tier);
      if (routedModel) request.model = routedModel;
      // A turn carrying an image (camera / screenshot) needs a vision-capable model —
      // route it to one if the provider has it installed, so descriptions are accurate.
      const hasImage = request.messages.some((m) => m.images?.length);
      if (hasImage) {
        const vm = provider.visionModel?.();
        if (vm) request.model = vm;
      }
      // Behavioral contract for this turn: initiative (deliver, don't punt), and for genuinely
      // complex/decision/diagnostic turns, compact directives to model the problem, weigh
      // options against the owner's goals, and challenge the leading conclusion. Only the
      // pieces that apply are injected; a simple turn gets nothing. Consequential actions are
      // never pushed to "just do it" — they still route through the permission system.
      const directive = cognitiveDirective(plan);
      if (directive) {
        request.system = [request.system, directive].filter(Boolean).join("\n\n");
      }
      this.d.logger.info("orchestrator.cognitive_plan", {
        complexity: plan.complexity,
        initiative: plan.initiative,
        reasoning: plan.reasoning,
        decision: plan.decision,
        adversarial: plan.adversarial,
        consequential: plan.consequential,
        tier: plan.tier,
        model: request.model,
      });

      // Reserve the assistant message id up front so streamed deltas can target
      // the right bubble in the UI before the full message is persisted.
      const assistantId = createId("msg");

      this.d.events.emit(
        "MODEL_REQUEST",
        { provider: provider.info.id, agent: agent.id },
        traceId,
      );
      this.d.events.emit(
        "MODEL_STREAM_START",
        { conversationId, messageId: assistantId, provider: provider.info.id },
        traceId,
      );
      const started = now();
      const result = await agent.handle(
        {
          request,
          userText: text,
          traceId,
          signal,
          onDelta: (delta) =>
            this.d.events.emit(
              "MODEL_DELTA",
              { conversationId, messageId: assistantId, delta },
              traceId,
            ),
        },
        {
          provider,
          tools: this.d.tools,
          events: this.d.events,
          logger: this.d.logger,
        },
      );
      const latencyMs = now() - started;
      this.d.events.emit(
        "MODEL_RESPONSE",
        { provider: result.provider, model: result.model, latencyMs },
        traceId,
      );

      const assistantMessage: Message = {
        id: assistantId,
        conversationId,
        role: "assistant",
        content: result.content,
        createdAt: now(),
        metadata: {
          provider: result.provider,
          model: result.model,
          agent: agent.id,
          latencyMs,
          demo: provider.info.demo,
          toolActivity: result.toolActivity,
          skills: appliedSkills.length ? appliedSkills : undefined,
          knowledge: knowledgeSources.length ? knowledgeSources : undefined,
        },
      };
      await this.d.memory.append(assistantMessage);
      this.d.tasks.finish(task.id, "completed", traceId);
      return assistantMessage;
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      const classified = classifyError(err);
      this.d.logger.error("orchestrator.turn_failed", { error, category: classified.category });
      this.d.events.emit("ERROR", { stage: "turn", error, category: classified.category }, traceId);
      this.d.tasks.finish(task.id, "failed", traceId);

      const failMessage: Message = {
        id: createId("msg"),
        conversationId,
        role: "assistant",
        content: `⚠ ${classified.message} Sable itself is still running — check the System panel${classified.category === "provider-not-ready" ? " or switch providers in Settings" : ""}.`,
        createdAt: now(),
        metadata: { error: true, errorCategory: classified.category },
      };
      await this.d.memory.append(failMessage);
      return failMessage;
    }
  }
}
