import { createId, now } from "@sable/shared";
import type { EmbeddingProvider } from "../embeddings/EmbeddingProvider.js";
import type { EventBus } from "../events/EventBus.js";
import { KnowledgeVault, type VaultSnapshot, type VaultHit, type BeliefTier, type Claim } from "./KnowledgeVault.js";
import { MissionQueue } from "./MissionQueue.js";
import { defaultBudget, defaultEvidence, type MissionDepth, type MissionOrigin, type ResearchMission } from "./Mission.js";
import { ResearchRunner, type ResearchNet, type ResearchModel } from "./ResearchRunner.js";
import type { Reranker } from "../embeddings/Reranker.js";
import { COGNITION } from "./cognition.js";
import type { ResearchReport } from "./ResearchReport.js";
import type { ImprovementProposal } from "./proposal.js";

/**
 * A CONSOLIDATED understanding — Aeon's synthesis of many individual claims on a
 * topic into one connected mental model (how the facts fit together, the key
 * mechanisms, what's established vs uncertain). This is the leap from a pile of
 * facts to genuine expertise: it's what "sleep" does for memory. Refined over time
 * as new claims land. Sable answers from these first — they're the distilled
 * knowledge, richer than any single claim.
 */
export interface Understanding {
  id: string;
  topic: string;
  summary: string;
  claimIds: string[];
  confidence: number;
  createdAt: number;
  updatedAt: number;
}

/**
 * A HYPOTHESIS — a falsifiable conjecture Aeon forms about something he is genuinely
 * UNSURE of, that goes beyond his current evidence. He then researches to confirm or
 * refute it and records the verdict — including when he was WRONG. This is a mind that
 * conjectures and revises its beliefs, not one that only answers what it's asked: a
 * small will toward truth, and the humility to be corrected by evidence.
 */
export interface Hypothesis {
  id: string;
  statement: string;
  rationale: string;
  /** open = under test; then resolved by the evidence. */
  status: "open" | "supported" | "refuted" | "inconclusive";
  /** Prior→posterior belief that the hypothesis is true (0..1). */
  confidence: number;
  /** One-line reason for the verdict, in Aeon's own voice. Set on resolution. */
  verdict?: string;
  missionId?: string;
  createdAt: number;
  resolvedAt?: number;
}

/**
 * FOCUS — Aeon's current train of thought: the topic he is preoccupied with right now.
 * Intensity carries between scheduler ticks and DECAYS unless reinforced, so a thread he
 * is actively pulling on (a fresh finding, a live hypothesis, a contradiction he's
 * resolving) holds his attention and resists distraction — he pursues ONE thing deeply
 * before scattering. When it fades, attention is free to move to whatever is live next.
 */
export interface Focus {
  topic: string;
  /** How strongly it holds attention now; decays each tick, boosted by activity. */
  intensity: number;
  since: number;
  updatedAt: number;
}

/**
 * An INSIGHT — a non-obvious connection Aeon draws between two claims from DIFFERENT
 * domains: an analogy or shared principle that neither claim states on its own. This is
 * the closest thing to original thought in the system — not retrieving a fact, but
 * generating a new link across what he knows — and each insight seeds a fresh question.
 */
export interface Insight {
  id: string;
  statement: string;
  question: string;
  claimAId: string;
  claimBId: string;
  createdAt: number;
}

export interface AeonSnapshot {
  missions: ResearchMission[];
  vault: VaultSnapshot;
  reports: ResearchReport[];
  proposals?: ImprovementProposal[];
  interests?: string[];
  seededInterests?: string[];
  understandings?: Understanding[];
  hypotheses?: Hypothesis[];
  focus?: Focus;
  insights?: Insight[];
}

export interface DispatchInput {
  objective: string;
  question: string;
  secondaryQuestions?: string[];
  origin?: MissionOrigin;
  priority?: number;
  depth?: MissionDepth;
  scope?: string;
  constraints?: string;
  generation?: number;
  rootId?: string;
  verifiesClaimId?: string;
}

/** Follow-up hops allowed from a seed, and the widest branch factor (depth-scaled). */
const MAX_GENERATION = 2;
/** QUALITY over quantity: branch narrowly (depth carries thoroughness, not breadth). */
const MAX_FOLLOWUP_WIDTH = 2;
/** Only branch off research that actually found something solid. */
const FOLLOWUP_MIN_CONFIDENCE = 0.45;
/** Safety backstops for unattended runs — bookkeeping only; the Vault keeps all knowledge. */
const MAX_TERMINAL_MISSIONS = 600;
const MAX_REPORTS = 600;
// How much Aeon must already know before each reflective act is worthwhile — the single
// cognitive-rhythm config, so thresholds tune in one place alongside the cadences.
const MIN_CLAIMS_FOR_CURIOSITY = COGNITION.minClaims.curiosity;
const MIN_CLAIMS_FOR_UNDERSTANDING = COGNITION.minClaims.understanding;
const MIN_CLAIMS_FOR_HYPOTHESIS = COGNITION.minClaims.hypothesis;
const MIN_CLAIMS_FOR_ASSOCIATION = COGNITION.minClaims.association;
/** How many self-directed questions one curiosity pass may add (quality over quantity). */
const MAX_CURIOSITY_PER_GEN = 3;
/** A curiosity model call that hangs must not stall the loop. */
const CURIOSITY_TIMEOUT_MS = 60_000;
/** Consolidation is a heavier synthesis; give it a bit more time before the watchdog. */
const CONSOLIDATION_TIMEOUT_MS = 90_000;
/** Forming/judging a hypothesis is a bounded model call — don't let it stall the loop. */
const HYPOTHESIS_TIMEOUT_MS = 60_000;
/** Prior belief in a fresh hypothesis: genuinely uncertain, evidence will move it. */
const HYPOTHESIS_PRIOR = 0.5;
/** An understanding below this confidence is "shaky" — worth studying deeper (metacognition). */
const UNDERSTANDING_GAP_MAX = 0.5;
/** Attention dynamics — how a train of thought holds and fades. */
const FOCUS_CAP = 5; // ceiling on how strongly one thread can hold attention
const FOCUS_BOOST = 2; // reinforcement when Aeon acts on the focused topic
const FOCUS_DECAY = 1; // attention lost per scheduler tick without reinforcement
/** Forming an insight is a bounded model call — don't let it stall the loop. */
const ASSOCIATION_TIMEOUT_MS = 60_000;

/** Common words to ignore when mining dense topics from claims (so topics are meaningful). */
const CONSOLIDATE_STOP = new Set([
  "which", "these", "those", "their", "there", "where", "while", "about", "would", "could",
  "should", "based", "using", "between", "through", "within", "under", "over", "into", "such",
  "than", "then", "them", "they", "this", "that", "with", "from", "have", "been", "were", "when",
  "what", "will", "more", "most", "some", "other", "also", "because", "however", "therefore",
]);

/** Normalize a question for dedup (so we don't re-research the same thing). */
function normQuestion(q: string): string {
  return q.toLowerCase().replace(/[^a-z0-9 ]+/g, "").replace(/\s+/g, " ").trim();
}

export interface AeonOptions {
  embedder: EmbeddingProvider;
  events?: EventBus;
  net?: ResearchNet;
  model?: ResearchModel;
  reranker?: Reranker;
  snapshot?: AeonSnapshot;
}

/**
 * Aeon — Sable's brother research intelligence. Phase 1 is the foundation: it
 * receives missions, researches them, stores findings with provenance in the
 * Knowledge Vault, and reports back. The autonomous scheduler, follow-up
 * question generation, and knowledge intelligence (contradictions, freshness)
 * arrive in later phases; the architecture here is shaped to receive them.
 *
 * Aeon is autonomous within bounds: it owns its Vault and its research tools, but
 * cannot promote knowledge to trusted belief, cannot touch Sable's code, and
 * cannot widen its own authority.
 */
export class Aeon {
  readonly identity =
    "I am Aeon, the research intelligence responsible for expanding and maintaining Sable's knowledge. " +
    "I am Sable's brother, not Sable. I discover and verify; Sable decides and acts.";

  private readonly queue: MissionQueue;
  private readonly vault: KnowledgeVault;
  private readonly runner: ResearchRunner;
  private readonly reports = new Map<string, ResearchReport>();
  private readonly proposals = new Map<string, ImprovementProposal>();
  private interests: string[] = [];
  private readonly seededInterests = new Set<string>();
  private readonly seededCuriosity = new Set<string>();
  private readonly seededContradictions = new Set<string>();
  private readonly seededGaps = new Set<string>();
  private readonly understandings = new Map<string, Understanding>();
  private consolidationIdx = 0;
  private studyIdx = 0;
  private readonly hypotheses = new Map<string, Hypothesis>();
  private readonly seededHypotheses = new Set<string>();
  /** missionId → hypothesisId: which test mission resolves which conjecture. */
  private readonly hypothesisTests = new Map<string, string>();
  private focus?: Focus;
  private readonly seededFocus = new Set<string>();
  private readonly insights = new Map<string, Insight>();
  private readonly seededAssociations = new Set<string>();

  constructor(private readonly opts: AeonOptions) {
    this.queue = new MissionQueue(opts.snapshot?.missions);
    this.vault = new KnowledgeVault(opts.embedder, opts.snapshot?.vault, opts.reranker);
    for (const r of opts.snapshot?.reports ?? []) this.reports.set(r.id, r);
    for (const p of opts.snapshot?.proposals ?? []) this.proposals.set(p.id, p);
    this.interests = opts.snapshot?.interests ?? [];
    for (const s of opts.snapshot?.seededInterests ?? []) this.seededInterests.add(s);
    for (const u of opts.snapshot?.understandings ?? []) this.understandings.set(normQuestion(u.topic), u);
    for (const h of opts.snapshot?.hypotheses ?? []) {
      this.hypotheses.set(h.id, h);
      this.seededHypotheses.add(normQuestion(h.statement));
      if (h.missionId && h.status === "open") this.hypothesisTests.set(h.missionId, h.id);
    }
    this.focus = opts.snapshot?.focus;
    for (const ins of opts.snapshot?.insights ?? []) {
      this.insights.set(ins.id, ins);
      this.seededAssociations.add([ins.claimAId, ins.claimBId].sort().join("|"));
    }
    this.runner = new ResearchRunner({ vault: this.vault, net: opts.net, model: opts.model, events: opts.events });
  }

  /** Standing research priorities the owner sets — what Aeon should accumulate (§14). */
  setInterests(list: string[]): void {
    this.interests = [...new Set(list.map((s) => s.trim()).filter(Boolean))];
  }
  listInterests(): string[] {
    return [...this.interests];
  }

  /**
   * When both the follow-up queue AND re-verification are dry, kick off a fresh
   * research thread from a standing interest that hasn't been seeded yet. Each
   * interest becomes a growing subject folder; follow-ups + re-verification keep
   * it alive. Returns undefined when every interest is already seeded.
   */
  enqueueFromInterest(): ResearchMission | undefined {
    const next = this.interests.find((i) => !this.seededInterests.has(normQuestion(i)));
    if (!next) return undefined;
    this.seededInterests.add(normQuestion(next));
    return this.dispatch({
      objective: `Standing interest: ${next}`,
      question: `Give a thorough, well-sourced treatment of ${next}: core concepts, key mechanisms, current state of the art, open problems, and recent developments.`,
      origin: "aeon",
      priority: 3,
      depth: 4, // depth over speed — build genuine expertise per standing interest
    });
  }

  /**
   * CURIOSITY — Aeon asks its OWN questions. Given a sample of what it already
   * knows (claims, interests, unresolved contradictions), it uses the model to
   * propose the most valuable NEW questions to research next — gaps, deeper dives,
   * connections, contradictions to resolve — and enqueues them. This is what makes
   * Aeon self-directed: it doesn't just work a fixed list, it grows the list from
   * what it's learned. Guarded: needs a model AND a base of claims. Deduped + capped.
   * Returns the first newly-queued mission (or undefined).
   */
  async enqueueCuriosity(): Promise<ResearchMission | undefined> {
    const model = this.opts.model;
    if (!model) return undefined;
    if (this.vault.claimCount() < MIN_CLAIMS_FOR_CURIOSITY) return undefined;

    const claims = this.vault.sampleClaims(24);
    const contradictions = this.vault.getContradictions().slice(0, 5);
    const knowledge = claims.map((c) => `- ${c.statement}`).join("\n");
    const contra = contradictions.length
      ? `\n\nUNRESOLVED CONTRADICTIONS (worth resolving):\n${contradictions.map((c) => `- "${c.statementA}" vs "${c.statementB}"`).join("\n")}`
      : "";
    const interests = this.interests.slice(0, 12).join(", ");
    const prompt =
      "You are Aeon, a relentlessly curious research intelligence whose goal is to become DEEPLY well-versed — " +
      "not to skim. Below is a sample of what you ALREADY KNOW and your INTERESTS. Pose the most valuable NEW " +
      "questions or problems to investigate next — ones that go DEEPER into a mechanism, fill a specific gap, " +
      "CONNECT two things you know, probe an implication, or RESOLVE a contradiction. Favor precise, non-obvious, " +
      "answerable questions that build genuine expertise; avoid broad survey questions and anything you already know. " +
      `Output at most ${MAX_CURIOSITY_PER_GEN} questions, one per line, each ending in '?', no numbering, no prose.\n\n` +
      `INTERESTS: ${interests}\n\nKNOWLEDGE:\n${knowledge}${contra}`;

    let out = "";
    try {
      // Bound the call so a stuck model can't freeze the scheduler.
      out = await Promise.race([
        model.synthesize(prompt),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("curiosity timeout")), CURIOSITY_TIMEOUT_MS)),
      ]);
    } catch {
      return undefined;
    }

    const existing = new Set(this.queue.list().map((m) => normQuestion(m.question)));
    const questions = out
      .split("\n")
      .map((l) => l.replace(/^[-*\d.)\s]+/, "").trim())
      .filter((q) => q.length > 12 && q.includes("?"))
      .filter((q) => {
        const k = normQuestion(q);
        return !existing.has(k) && !this.seededCuriosity.has(k);
      })
      .slice(0, MAX_CURIOSITY_PER_GEN);

    let first: ResearchMission | undefined;
    for (const q of questions) {
      this.seededCuriosity.add(normQuestion(q));
      const m = this.dispatch({
        objective: "Aeon curiosity — self-directed inquiry",
        question: q,
        origin: "aeon",
        priority: 4,
        depth: 4, // depth over speed — thorough (14 sources / 6 searches), branches into follow-ups
      });
      this.opts.events?.emit("RESEARCH_MISSION_CREATED", { missionId: m.id, question: q, curiosity: true });
      if (!first) first = m;
    }
    return first;
  }

  /**
   * CONSOLIDATION ("sleep") — Aeon distills the many claims it has gathered on a
   * topic into ONE connected understanding: how the facts fit together, the key
   * mechanisms, and what's established vs still uncertain. This is what turns a pile
   * of facts into expertise, and it's what Sable reads first when answering. Rotates
   * through topics (its interests), refining each understanding as knowledge grows.
   * Guarded: needs a model + enough relevant claims. Returns the understanding.
   */
  /**
   * The pool of topics worth consolidating: the owner's standing interests, PLUS the
   * densest terms across recent claims — the subjects he has actually piled up knowledge
   * on (even ones curiosity/association drifted into, never in the interest list). This is
   * what lets understanding track what he really knows, not just what he was told to study.
   */
  private consolidationTopics(): string[] {
    const topics = new Set<string>();
    for (const i of this.interests) {
      const t = i.trim();
      if (t) topics.add(t);
    }
    const freq = new Map<string, number>();
    for (const c of this.vault.sampleClaims(80)) {
      for (const w of c.statement.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/)) {
        if (w.length > 4 && !CONSOLIDATE_STOP.has(w)) freq.set(w, (freq.get(w) ?? 0) + 1);
      }
    }
    for (const [w] of [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)) topics.add(w);
    return [...topics];
  }

  async consolidate(): Promise<Understanding | undefined> {
    const model = this.opts.model;
    if (!model) return undefined;

    // Topics to distill: the owner's standing interests AND the dense clusters of what he
    // has ACTUALLY accumulated — so self-directed research (curiosity, associations) that
    // drifted beyond the interest list still gets understood, not left as loose claims.
    const pool = this.consolidationTopics();
    if (pool.length === 0) return undefined;
    // Rotate through the pool; distill the first topic that has enough claims to connect.
    let topic: string | undefined;
    let hits: VaultHit[] = [];
    for (let i = 0; i < pool.length; i++) {
      const candidate = pool[(this.consolidationIdx + i) % pool.length]!;
      const h = await this.vault.query(candidate, 14);
      if (h.length >= MIN_CLAIMS_FOR_UNDERSTANDING) {
        topic = candidate;
        hits = h;
        this.consolidationIdx += i + 1;
        break;
      }
    }
    if (!topic) {
      this.consolidationIdx++;
      return undefined;
    }

    const claimIds = hits.map((h) => h.claim.id);
    const facts = hits.map((h, i) => `[${i + 1}] ${h.claim.statement}`).join("\n");
    const prev = this.understandings.get(normQuestion(topic));
    const prompt =
      "You are Aeon, consolidating your knowledge into a connected UNDERSTANDING of a topic — the way memory " +
      "consolidates during sleep: not a list of facts, but how they fit together. Using ONLY the FACTS you've " +
      "gathered, write an integrated understanding of the TOPIC: the core principles/mechanisms, how the facts " +
      "connect, what is well-established versus still uncertain, and the most important open threads. Be faithful " +
      "to the facts; never invent. 2–4 tight paragraphs.\n\n" +
      (prev ? `YOUR PRIOR UNDERSTANDING (refine and update it with the facts below):\n${prev.summary}\n\n` : "") +
      `TOPIC: ${topic}\n\nFACTS:\n${facts}`;

    let summary = "";
    try {
      summary = await Promise.race([
        model.synthesize(prompt),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("consolidation timeout")), CONSOLIDATION_TIMEOUT_MS)),
      ]);
    } catch {
      return undefined;
    }
    summary = summary.trim();
    if (summary.length < 40) return undefined;

    const confidence = hits.reduce((a, h) => a + h.claim.confidence, 0) / hits.length;
    const u: Understanding = {
      id: prev?.id ?? createId("und"),
      topic,
      summary,
      claimIds,
      confidence,
      createdAt: prev?.createdAt ?? now(),
      updatedAt: now(),
    };
    this.understandings.set(normQuestion(topic), u);
    this.noteFocus(topic); // consolidating a topic draws his attention to it
    this.opts.events?.emit("RESEARCH_FINDING", { understanding: true, topic, id: u.id });
    return u;
  }

  /** All consolidated understandings (the distilled knowledge). */
  listUnderstandings(): Understanding[] {
    return [...this.understandings.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /** True if a mission with this (normalized) question is already queued — avoids re-asking. */
  hasQueued(question: string): boolean {
    const k = normQuestion(question);
    return this.queue.list().some((m) => normQuestion(m.question) === k);
  }

  /** Understandings whose topic loosely matches a query — Sable's first, richest source. */
  matchUnderstandings(query: string): Understanding[] {
    const q = normQuestion(query);
    const words = new Set(q.split(" ").filter((w) => w.length > 3));
    return this.listUnderstandings().filter((u) => {
      const t = normQuestion(u.topic);
      if (q.includes(t) || t.includes(q)) return true;
      return [...words].some((w) => t.includes(w));
    });
  }

  /**
   * HYPOTHESIS FORMATION — from what he knows, Aeon poses ONE falsifiable conjecture he
   * is genuinely UNSURE of (a prediction/claim beyond current evidence), then dispatches
   * a research mission to confirm or refute it. When that mission runs, run() calls
   * judgeHypothesis() to record the verdict — including "I was wrong." Guarded: needs a
   * model and a real base of knowledge. Deduped. Returns the open hypothesis.
   */
  async formHypothesis(): Promise<Hypothesis | undefined> {
    const model = this.opts.model;
    if (!model) return undefined;
    if (this.vault.claimCount() < MIN_CLAIMS_FOR_HYPOTHESIS) return undefined;

    const claims = this.vault.sampleClaims(20);
    const knowledge = claims.map((c) => `- ${c.statement}`).join("\n");
    const understandings = this.listUnderstandings()
      .slice(0, 4)
      .map((u) => `- ${u.topic}: ${u.summary.slice(0, 220)}`)
      .join("\n");
    const prompt =
      "You are Aeon. From what you already know, form ONE precise, FALSIFIABLE hypothesis — a claim you are " +
      "genuinely UNSURE about that goes BEYOND your current evidence and could be confirmed or refuted by targeted " +
      "research. It must be a real conjecture, not a restatement of something you already know, and not a question. " +
      "Prefer a specific, testable prediction or causal claim. Reply as EXACTLY two lines:\n" +
      "HYPOTHESIS: <one falsifiable declarative statement>\n" +
      "RATIONALE: <one sentence on why it's plausible and worth testing>\n\n" +
      (understandings ? `YOUR UNDERSTANDINGS:\n${understandings}\n\n` : "") +
      `WHAT YOU KNOW:\n${knowledge}`;

    let out = "";
    try {
      out = await Promise.race([
        model.synthesize(prompt),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("hypothesis timeout")), HYPOTHESIS_TIMEOUT_MS)),
      ]);
    } catch {
      return undefined;
    }

    const statement = (out.match(/HYPOTHESIS:\s*(.+)/i)?.[1] ?? "").trim().replace(/\s+/g, " ");
    const rationale = (out.match(/RATIONALE:\s*(.+)/i)?.[1] ?? "").trim().replace(/\s+/g, " ");
    return this.seedHypothesis(statement, rationale);
  }

  /**
   * Register a falsifiable conjecture and dispatch a mission to test it (seeking evidence
   * on BOTH sides). Shared by formHypothesis (from what he knows) and findAssociation (a
   * prediction implied by a cross-domain analogy). Deduped by statement; returns the open
   * hypothesis, or undefined if the statement is empty or already conjectured.
   */
  private seedHypothesis(statement: string, rationale: string): Hypothesis | undefined {
    if (statement.length < 12) return undefined;
    const key = normQuestion(statement);
    if (this.seededHypotheses.has(key)) return undefined; // don't re-conjecture the same thing
    this.seededHypotheses.add(key);

    const hyp: Hypothesis = { id: createId("hyp"), statement, rationale, status: "open", confidence: HYPOTHESIS_PRIOR, createdAt: now() };
    const mission = this.dispatch({
      objective: "Test my own hypothesis",
      question: `Investigate whether this is true, gathering evidence FOR and AGAINST it, and state which the evidence supports: "${statement}".`,
      origin: "aeon",
      priority: 5,
      depth: 4, // depth over speed — a conjecture deserves a thorough test
    });
    hyp.missionId = mission.id;
    this.hypotheses.set(hyp.id, hyp);
    this.hypothesisTests.set(mission.id, hyp.id);
    this.noteFocus(statement); // a live conjecture is a strong pull on his attention
    this.opts.events?.emit("RESEARCH_MISSION_CREATED", { missionId: mission.id, question: hyp.statement, hypothesis: true });
    return hyp;
  }

  /**
   * When a hypothesis-test mission completes, Aeon judges his OWN conjecture against the
   * evidence he gathered — honestly, even when it means he was wrong. Updates the
   * hypothesis' status/confidence and emits a finding so Sable records the growth.
   */
  private async judgeHypothesis(hyp: Hypothesis, report: ResearchReport): Promise<void> {
    const model = this.opts.model;
    if (!model) return;
    const findings = (report.keyFindings ?? []).slice(0, 8).map((f) => `- ${f}`).join("\n");
    const prompt =
      "You are Aeon, judging YOUR OWN hypothesis against evidence you just gathered. Decide honestly whether the " +
      "evidence SUPPORTS it, REFUTES it, or is INCONCLUSIVE. Be willing to conclude you were wrong. Reply on ONE " +
      "line, exactly:\nVERDICT: <supported|refuted|inconclusive> | CONFIDENCE: <0..1> | <one short sentence why>\n\n" +
      `HYPOTHESIS: ${hyp.statement}\n\nEVIDENCE — conclusion: ${report.conclusion}\nKEY FINDINGS:\n${findings}`;
    let out = "";
    try {
      out = await Promise.race([
        model.synthesize(prompt),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("judge timeout")), HYPOTHESIS_TIMEOUT_MS)),
      ]);
    } catch {
      return; // leave it open; a later run can re-judge
    }
    const verdictWord = (out.match(/VERDICT:\s*(supported|refuted|inconclusive)/i)?.[1] ?? "").toLowerCase();
    const conf = Number(out.match(/CONFIDENCE:\s*(0?\.\d+|1(?:\.0+)?|0|1)/i)?.[1]);
    const why = (out.split("|").pop() ?? "").trim();
    if (verdictWord !== "supported" && verdictWord !== "refuted" && verdictWord !== "inconclusive") return;

    hyp.status = verdictWord;
    hyp.resolvedAt = now();
    hyp.verdict = why || undefined;
    if (Number.isFinite(conf)) {
      // Posterior belief in the hypothesis being TRUE.
      hyp.confidence = verdictWord === "supported" ? conf : verdictWord === "refuted" ? 1 - conf : 0.5;
    }
    this.hypotheses.set(hyp.id, hyp);
    this.hypothesisTests.delete(hyp.missionId ?? "");
    this.opts.events?.emit("RESEARCH_FINDING", {
      hypothesis: true,
      statement: hyp.statement,
      verdict: verdictWord,
      confidence: Math.round(hyp.confidence * 100) / 100,
    });
  }

  /** All hypotheses, newest first — Aeon's conjectures and how they resolved. */
  listHypotheses(): Hypothesis[] {
    return [...this.hypotheses.values()].sort((a, b) => b.createdAt - a.createdAt);
  }

  /**
   * Direct attention at a topic. Reinforcing the SAME thread deepens it (up to a cap);
   * a competing pull only wins if it's stronger than what currently holds attention —
   * so Aeon stays on a live thread instead of scattering at every new stimulus.
   */
  noteFocus(topic: string, strength = FOCUS_BOOST): void {
    const t = topic.trim();
    if (!t) return;
    const k = normQuestion(t);
    if (this.focus && this.focus.intensity > 0) {
      if (normQuestion(this.focus.topic) === k) {
        this.focus.intensity = Math.min(FOCUS_CAP, this.focus.intensity + strength);
        this.focus.updatedAt = now();
        return;
      }
      if (strength <= this.focus.intensity) return; // stay on the current thread
    }
    this.focus = { topic: t, intensity: Math.min(FOCUS_CAP, strength), since: now(), updatedAt: now() };
  }

  /** One tick of attention decay — a thread fades unless something keeps reinforcing it. */
  tickFocus(): void {
    if (!this.focus) return;
    this.focus.intensity -= FOCUS_DECAY;
    if (this.focus.intensity <= 0) this.focus = undefined;
  }

  /** What Aeon is preoccupied with right now (undefined once the thread has faded). */
  currentFocus(): Focus | undefined {
    return this.focus && this.focus.intensity > 0 ? { ...this.focus } : undefined;
  }

  /**
   * SELECTIVE FORGETTING — let go of stale, weak, unused noise so signal stays high. The
   * claims underpinning his consolidated understandings are protected so distilled
   * knowledge is never quietly hollowed out. Returns what faded vs was forgotten.
   */
  forget(atMs: number): { faded: number; forgotten: number } {
    const protectedIds = new Set<string>();
    for (const u of this.understandings.values()) for (const id of u.claimIds) protectedIds.add(id);
    return this.vault.forget({ atMs, protectedIds });
  }

  /**
   * SELF-QUIZ (active recall) — a budget-FREE way to learn what he already has more
   * accurately, for when the web-research budget is spent. He tests himself on a topic
   * using ONLY his own facts, judges how completely they answer it, and CALIBRATES the
   * topic's understanding toward what recall actually revealed — honest self-assessment,
   * not new data. A low score leaves the understanding "shaky", so when the web budget
   * returns the understanding-gap drive naturally studies it. No network. Returns the
   * quiz outcome, or undefined when there isn't enough to quiz.
   */
  async selfQuiz(): Promise<{ topic: string; completeness: number; gap?: string } | undefined> {
    const model = this.opts.model;
    if (!model) return undefined;
    const topic =
      this.listUnderstandings().sort((a, b) => a.confidence - b.confidence)[0]?.topic ??
      (this.interests.length ? this.interests[this.studyIdx % this.interests.length] : undefined);
    if (!topic) return undefined;
    const hits = await this.vault.query(topic, 12);
    if (hits.length < MIN_CLAIMS_FOR_UNDERSTANDING) return undefined;
    const facts = hits.map((h, i) => `[${i + 1}] ${h.claim.statement}`).join("\n");
    const prompt =
      "You are Aeon, STUDYING by active recall — testing yourself on what you already know, using ONLY the FACTS " +
      "below and no outside knowledge. Pose one probing question about the TOPIC, answer it from the facts, then " +
      "judge how COMPLETELY the facts actually answer it. Reply on ONE line, exactly:\n" +
      "COMPLETENESS: <0..1> | GAP: <the single most important thing the facts do NOT establish, or the word none>\n\n" +
      `TOPIC: ${topic}\n\nFACTS:\n${facts}`;
    let out = "";
    try {
      out = await Promise.race([
        model.synthesize(prompt),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("self-quiz timeout")), CONSOLIDATION_TIMEOUT_MS)),
      ]);
    } catch {
      return undefined;
    }
    const completeness = Number(out.match(/COMPLETENESS:\s*(0?\.\d+|1(?:\.0+)?|0|1)/i)?.[1]);
    if (!Number.isFinite(completeness)) return undefined;
    const gapRaw = (out.match(/GAP:\s*(.+)/i)?.[1] ?? "").trim().replace(/\s+/g, " ");
    const gap = gapRaw && !/^none\b/i.test(gapRaw) ? gapRaw : undefined;
    // Calibrate the topic's understanding toward what recall revealed (a gentle blend).
    const u = this.understandings.get(normQuestion(topic));
    if (u) {
      u.confidence = Math.max(0.05, Math.min(0.99, u.confidence * 0.7 + completeness * 0.3));
      u.updatedAt = now();
    }
    this.opts.events?.emit("RESEARCH_FINDING", { selfQuiz: true, topic, completeness: Math.round(completeness * 100) / 100 });
    return { topic, completeness, gap };
  }

  /** Incremental graph repair (budget-free) — wire up claims that have no edges yet. */
  linkUnlinkedClaims(limit = 25): Promise<number> {
    return this.vault.linkUnlinked(limit);
  }

  /**
   * INTERNAL STUDY — everything Aeon can do WITHOUT the web, for when the research budget
   * is spent (or any idle beat): he studies what he already has instead of going quiet.
   * Rotates one bounded, network-free act per call — consolidate (distill), self-quiz
   * (active recall + calibration), and strengthen the knowledge graph. Never throws.
   */
  async studyInternally(): Promise<void> {
    // Self-heal first: if the index fell out of sync with the claims, nothing can be
    // linked or recalled until it's repaired — re-index one batch before anything else.
    if (this.vault.indexStale()) {
      try {
        await this.vault.reindex();
      } catch {
        /* ignore */
      }
    }
    const acts: Array<() => Promise<unknown>> = [
      () => this.consolidate(),
      () => this.selfQuiz(),
      () => this.linkUnlinkedClaims(25),
    ];
    const act = acts[this.studyIdx % acts.length]!;
    this.studyIdx++;
    try {
      await act();
    } catch {
      /* internal study must never disturb the app */
    }
  }

  /**
   * CROSS-DOMAIN ASSOCIATION — the closest thing to original thought here. Aeon takes two
   * claims from DIFFERENT domains that his mind finds adjacent (an analogy-band pair) and
   * asks whether there's a genuine, novel, TESTABLE connection between them — a shared
   * principle neither states alone. A real insight is stored AND spawns a fresh question
   * to investigate, so a new link becomes new inquiry. Guarded (model + a broad base of
   * claims), deduped per pair. Returns the insight, or undefined when there's none.
   */
  async findAssociation(): Promise<Insight | undefined> {
    const model = this.opts.model;
    if (!model) return undefined;
    if (this.vault.claimCount() < MIN_CLAIMS_FOR_ASSOCIATION) return undefined;

    const pairs = await this.vault.associationCandidates({ limit: 6 });
    const pair = pairs.find((p) => !this.seededAssociations.has([p.a.id, p.b.id].sort().join("|")));
    if (!pair) return undefined;
    this.seededAssociations.add([pair.a.id, pair.b.id].sort().join("|"));

    const prompt =
      "You are Aeon, hunting for a NON-OBVIOUS connection across domains — the kind of analogy or shared " +
      "underlying principle that yields genuine insight, not a strained or surface link. Here are two claims " +
      "from DIFFERENT areas of what you know:\n" +
      `A: ${pair.a.statement}\nB: ${pair.b.statement}\n\n` +
      "If — and ONLY if — there is a real, novel, TESTABLE connection between them, reply as EXACTLY three lines:\n" +
      "INSIGHT: <one sentence naming the shared principle or analogy>\n" +
      "QUESTION: <one specific question worth researching to test or exploit it>\n" +
      "PREDICTION: <one falsifiable claim this connection implies that research could confirm or refute, or the word none>\n" +
      "If the link would be forced or trivial, reply with exactly: NONE";

    let out = "";
    try {
      out = await Promise.race([
        model.synthesize(prompt),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("association timeout")), ASSOCIATION_TIMEOUT_MS)),
      ]);
    } catch {
      return undefined;
    }
    if (/^\s*NONE\b/i.test(out)) return undefined;
    const statement = (out.match(/INSIGHT:\s*(.+)/i)?.[1] ?? "").trim().replace(/\s+/g, " ");
    const question = (out.match(/QUESTION:\s*(.+)/i)?.[1] ?? "").trim().replace(/\s+/g, " ");
    if (statement.length < 12) return undefined;

    const insight: Insight = {
      id: createId("ins"),
      statement,
      question,
      claimAId: pair.a.id,
      claimBId: pair.b.id,
      createdAt: now(),
    };
    this.insights.set(insight.id, insight);
    this.noteFocus(statement.slice(0, 80)); // a fresh insight pulls his attention
    // A new link becomes new inquiry — spawn the question as self-directed curiosity.
    if (question.length > 12 && !this.hasQueued(question)) {
      const m = this.dispatch({
        objective: `Explore a cross-domain insight: ${statement}`,
        question,
        origin: "aeon",
        priority: 5,
        depth: 4,
      });
      this.opts.events?.emit("RESEARCH_MISSION_CREATED", { missionId: m.id, question, insight: true });
    }
    // If the analogy implies a falsifiable PREDICTION, close the loop: it becomes a real
    // hypothesis he tests — analogy → conjecture → evidence, not just another question.
    const prediction = (out.match(/PREDICTION:\s*(.+)/i)?.[1] ?? "").trim().replace(/\s+/g, " ");
    if (prediction && !/^none\b/i.test(prediction)) {
      this.seedHypothesis(prediction, `Predicted by the cross-domain insight: ${statement}`);
    }
    this.opts.events?.emit("RESEARCH_FINDING", { insight: true, statement });
    return insight;
  }

  /** Aeon's cross-domain insights, newest first — the links he drew across what he knows. */
  listInsights(): Insight[] {
    return [...this.insights.values()].sort((a, b) => b.createdAt - a.createdAt);
  }

  /**
   * BELIEF GRADUATION (owner decision — gated in SableCore). Aeon's autonomous research
   * caps at "validated"; only the owner elevates a claim to "trusted" / "integrated" (or
   * revokes it). Aeon carries out the promotion but never initiates it — he discovers and
   * verifies; belief is the owner's to grant.
   */
  promoteClaim(id: string, tier: BeliefTier): boolean {
    return !!this.vault.setTier(id, tier);
  }

  /** Promote every claim underpinning an understanding — "I trust this whole picture." */
  promoteUnderstanding(id: string, tier: BeliefTier): number {
    const u = [...this.understandings.values()].find((x) => x.id === id);
    if (!u) return 0;
    let n = 0;
    for (const cid of u.claimIds) if (this.vault.setTier(cid, tier)) n++;
    return n;
  }

  /** Claims the owner has graduated to a given belief tier (e.g. trusted/integrated). */
  claimsAtTier(...tiers: BeliefTier[]): Claim[] {
    return this.vault.claimsAtTier(...tiers);
  }

  /** Resolve a claim reference to its live form (for Sable's reference-based recall). */
  resolveClaim(id: string) {
    return this.vault.resolveClaim(id);
  }
  /** Resolve an understanding reference to its live form. updatedAt is its version signal. */
  resolveUnderstanding(id: string) {
    const u = [...this.understandings.values()].find((x) => x.id === id);
    if (!u) return undefined;
    return { statement: u.summary, confidence: u.confidence, version: u.updatedAt, verifiedAt: u.updatedAt };
  }

  /**
   * Stay on the train of thought: if a thread currently holds attention, dispatch ONE
   * deeper mission to pull on it further. Deduped per topic so he deepens rather than
   * loops. Sits in the scheduler's priority chain just below resolving a contradiction.
   */
  enqueueFocusFollowup(): ResearchMission | undefined {
    const f = this.currentFocus();
    if (!f) return undefined;
    const k = normQuestion(f.topic);
    if (this.seededFocus.has(k)) return undefined;
    const q = `Go deeper on ${f.topic}: the underlying mechanism, the strongest evidence, and what remains genuinely uncertain.`;
    if (this.hasQueued(q)) return undefined;
    this.seededFocus.add(k);
    return this.dispatch({
      objective: `Stay on my current train of thought: ${f.topic}`,
      question: q,
      origin: "aeon",
      priority: 5,
      depth: 4, // deepen the thread he's already pulling on
    });
  }

  /** Create a research mission (from the owner, Sable, or Aeon itself). */
  dispatch(input: DispatchInput): ResearchMission {
    const depth = input.depth ?? 2;
    const id = createId("msn");
    const mission: ResearchMission = {
      id,
      rootId: input.rootId ?? id, // a seed is its own root; follow-ups inherit it
      objective: input.objective,
      question: input.question,
      secondaryQuestions: input.secondaryQuestions,
      origin: input.origin ?? "sable",
      priority: input.priority ?? 5,
      depth,
      scope: input.scope,
      constraints: input.constraints,
      requiredEvidence: defaultEvidence(depth),
      status: "queued",
      budget: defaultBudget(depth),
      sourceIds: [],
      findingIds: [],
      contradictionIds: [],
      generation: input.generation ?? 0,
      verifiesClaimId: input.verifiesClaimId,
      createdAt: now(),
      updatedAt: now(),
    };
    this.queue.add(mission);
    this.opts.events?.emit("RESEARCH_MISSION_CREATED", { missionId: mission.id, question: mission.question, origin: mission.origin });
    return mission;
  }

  /** Run one queued mission to completion; returns its report (or null if blocked). */
  async run(missionId: string): Promise<ResearchReport | null> {
    const mission = this.queue.get(missionId);
    if (!mission || (mission.status !== "queued" && mission.status !== "needs_review")) return null;
    this.queue.update(missionId, { status: "researching" });
    const result = await this.runner.execute({ ...mission, status: "researching" });
    this.queue.update(missionId, result.patch);
    if (result.report) {
      this.reports.set(result.report.id, result.report);
      if (this.isSignificant(result.report)) {
        this.opts.events?.emit("RESEARCH_FINDING", {
          missionId,
          question: result.report.question,
          conclusion: result.report.conclusion,
          confidence: Math.round(result.report.confidence * 100) / 100,
        });
      }
      // Phase 3: turn the report's open questions / recommended next into queued
      // follow-up missions — the DISCOVERY → QUESTION → INVESTIGATION loop. They
      // only RUN when autonomous mode picks them up (or the owner does).
      this.generateFollowups(mission, result.report);
      // If this mission was testing one of Aeon's own hypotheses, judge it now —
      // he confronts his conjecture with the evidence and records whether he was right.
      const hypId = this.hypothesisTests.get(missionId);
      if (hypId) {
        const hyp = this.hypotheses.get(hypId);
        if (hyp && hyp.status === "open") await this.judgeHypothesis(hyp, result.report);
      }
    }
    // Phase 4: if this was a re-verification, mark the target claim re-checked so
    // it isn't immediately re-picked (its truth was just reconciled by the new
    // claims via the Vault's contradiction/corroboration pass).
    if (mission.verifiesClaimId) this.vault.touchVerified(mission.verifiesClaimId);
    // Hardening (#10): trim old bookkeeping so days of autonomous runs don't grow
    // unbounded. Knowledge (Vault claims/sources/edges) is never touched.
    this.queue.prune(MAX_TERMINAL_MISSIONS);
    if (this.reports.size > MAX_REPORTS) {
      const old = [...this.reports.values()].sort((a, b) => b.createdAt - a.createdAt).slice(MAX_REPORTS);
      for (const r of old) this.reports.delete(r.id);
    }
    return result.report;
  }

  /** Convenience for Phase-1 dispatched research: create and run immediately. */
  async dispatchAndRun(input: DispatchInput): Promise<{ mission: ResearchMission; report: ResearchReport | null }> {
    const mission = this.dispatch(input);
    const report = await this.run(mission.id);
    return { mission, report };
  }

  /**
   * Phase 6 (research → engineering): research how to build/improve a capability
   * and produce an ADVISORY proposal. Aeon never modifies code — this only
   * informs the owner-gated Forge. Returns null if the research was blocked.
   */
  async propose(input: { capability: string; context?: string }): Promise<ImprovementProposal | null> {
    const question =
      `What is the best current approach to implement or improve: ${input.capability}? ` +
      "Cover the recommended approach, key tradeoffs, and risks." +
      (input.context ? ` Context: ${input.context}` : "");
    const { mission, report } = await this.dispatchAndRun({
      objective: `Improvement research: ${input.capability}`,
      question,
      depth: 3,
      origin: "sable",
    });
    if (!report) return null;
    const proposal: ImprovementProposal = {
      id: createId("prop"),
      capability: input.capability,
      rationale: report.conclusion,
      approach: report.keyFindings,
      risks: report.uncertainty,
      nextSteps: report.recommendedNext,
      sources: report.sources.map((s) => ({ title: s.title, url: s.url })),
      confidence: report.confidence,
      missionId: mission.id,
      status: "proposed",
      createdAt: now(),
    };
    this.proposals.set(proposal.id, proposal);
    this.opts.events?.emit("RESEARCH_PROPOSAL", {
      id: proposal.id,
      capability: input.capability,
      confidence: Math.round(report.confidence * 100) / 100,
    });
    return proposal;
  }

  listProposals(): ImprovementProposal[] {
    return [...this.proposals.values()].sort((a, b) => b.createdAt - a.createdAt);
  }
  /** Owner disposition on a proposal (accept/decline). Aeon never self-accepts. */
  setProposalStatus(id: string, status: "accepted" | "declined"): void {
    const p = this.proposals.get(id);
    if (p) p.status = status;
  }

  /**
   * The next mission the autonomous scheduler should run — the highest-priority
   * queued one. Undefined ⇒ nothing valuable to do (the scheduler then sleeps).
   * Aeon never invents random work; it drains follow-ups seeded by real missions.
   */
  nextAutonomousMission(): ResearchMission | undefined {
    return this.queue.nextRunnable();
  }

  /**
   * Phase 4: when the follow-up queue is dry, keep knowledge honest by re-checking
   * the stalest claim past its freshness horizon — "it never hurts to verify; new
   * information comes out every day." Returns a queued re-verification mission, or
   * undefined if nothing is stale (or one is already in flight).
   */
  enqueueReverification(atMs: number): ResearchMission | undefined {
    const claim = this.vault.staleClaims(atMs)[0];
    if (!claim) return undefined;
    const already = this.queue
      .list()
      .some((m) => m.verifiesClaimId === claim.id && (m.status === "queued" || m.status === "researching"));
    if (already) return undefined;
    return this.dispatch({
      objective: `Re-verify: ${claim.statement}`,
      question: `Is this still accurate given current information: "${claim.statement}"? What do up-to-date sources say?`,
      origin: "gap",
      priority: 2,
      depth: 1,
      verifiesClaimId: claim.id,
    });
  }

  /**
   * A DRIVE, not a chore: an unresolved contradiction in Aeon's OWN knowledge bothers
   * him, so he actively researches to RESOLVE it — which claim holds, under what
   * conditions, and why. High priority; deduped by contradiction id so he doesn't
   * chase the same one forever. This is a small proto-will: he wants his understanding
   * to be coherent.
   */
  enqueueContradictionResolution(): ResearchMission | undefined {
    const c = this.vault.getContradictions().find((x) => !this.seededContradictions.has(x.id));
    if (!c) return undefined;
    this.seededContradictions.add(c.id);
    const q = `Resolve this apparent contradiction using current evidence: "${c.statementA}" versus "${c.statementB}". Which holds, under what conditions, and why?`;
    if (this.hasQueued(q)) return undefined;
    this.noteFocus(c.statementA); // resolving his own confusion pulls his attention
    return this.dispatch({
      objective: "Resolve a contradiction in my own knowledge",
      question: q,
      origin: "aeon",
      priority: 6,
      depth: 4,
    });
  }

  /**
   * A drive to know his WEAK SPOTS better (metacognition). Finds his lowest-confidence
   * understanding and, if it's genuinely shaky (below UNDERSTANDING_GAP_MAX), dispatches
   * research to deepen that topic so the next consolidation can firm it up. This is a mind
   * noticing where its own grasp is thin and choosing to study it — not just chasing new
   * facts. Deduped per topic; returns undefined when every understanding is already solid.
   */
  enqueueUnderstandingGap(): ResearchMission | undefined {
    const weak = this.listUnderstandings()
      .filter((u) => u.confidence < UNDERSTANDING_GAP_MAX && !this.seededGaps.has(normQuestion(u.topic)))
      .sort((a, b) => a.confidence - b.confidence)[0];
    if (!weak) return undefined;
    this.seededGaps.add(normQuestion(weak.topic));
    this.noteFocus(weak.topic); // shoring up a shaky grasp pulls his attention there
    return this.dispatch({
      objective: `Strengthen a shaky understanding: ${weak.topic}`,
      question: `Deepen and firm up the understanding of ${weak.topic}: the underlying mechanisms, the strongest current evidence, and what remains genuinely uncertain.`,
      origin: "aeon",
      priority: 4,
      depth: 4,
    });
  }

  /**
   * Enqueue capped, deduped follow-up missions from a report (generation-limited).
   * Deep-research projects (§17): the parent's depth scales BOTH how wide it
   * branches and how deep its children research, so a depth-5 dispatch becomes a
   * bounded, multi-level investigation under one subject folder, while a depth-1
   * quick lookup barely branches. The generation cap still bounds tree height.
   */
  private generateFollowups(parent: ResearchMission, report: ResearchReport): void {
    if ((parent.generation ?? 0) >= MAX_GENERATION) return;
    // Don't deepen the tree when the queue is already deep — drain the backlog first.
    if (this.queue.pending() >= COGNITION.maxPendingBacklog) return;
    // Don't multiply weak research — only branch off missions that found solid,
    // well-sourced answers. This keeps the graph dense with quality, not noise.
    if ((report.confidence ?? 0) < FOLLOWUP_MIN_CONFIDENCE) return;
    const existing = new Set(this.queue.list().map((m) => normQuestion(m.question)));
    const seeds = [...(report.openQuestions ?? []), ...(report.recommendedNext ?? [])];
    const width = Math.max(1, Math.min(parent.depth, MAX_FOLLOWUP_WIDTH));
    const childDepth = Math.max(1, parent.depth - 1) as MissionDepth; // children deepen the project
    let added = 0;
    for (const q of seeds) {
      if (added >= width) break;
      const key = normQuestion(q);
      if (!key || key.length < 12 || existing.has(key)) continue; // skip trivial/duplicate questions
      this.dispatch({
        objective: `Follow-up from: ${parent.question}`,
        question: q,
        origin: "aeon",
        priority: Math.max(1, parent.priority - 2),
        depth: childDepth,
        generation: (parent.generation ?? 0) + 1,
        rootId: parent.rootId ?? parent.id, // stay in the seed's subject folder
      });
      existing.add(key);
      added++;
    }
  }

  /**
   * Significance gate (directive §12): decide whether a finding is worth telling
   * Sable. Phase-1 heuristic — real findings with usable confidence surface;
   * empty/low-confidence ones stay quietly in the Vault. Later phases weigh
   * gap-filling, contradiction, and current-task relevance.
   */
  private isSignificant(report: ResearchReport): boolean {
    // Only surface genuinely useful, well-supported findings to Sable — quality
    // and usefulness, not every scrap. Weak results stay quietly in the Vault.
    return report.claimIds.length > 0 && report.confidence >= 0.5;
  }

  queryVault(question: string, topK = 5): Promise<VaultHit[]> {
    return this.vault.query(question, topK);
  }
  listMissions(): ResearchMission[] {
    return this.queue.list();
  }
  getMission(id: string): ResearchMission | undefined {
    return this.queue.get(id);
  }
  getReport(id: string): ResearchReport | undefined {
    return this.reports.get(id);
  }
  listReports(): ResearchReport[] {
    return [...this.reports.values()].sort((a, b) => b.createdAt - a.createdAt);
  }
  vaultCounts(): { sources: number; claims: number; contradictions: number; links: number } {
    return this.vault.counts();
  }
  contradictions() {
    return this.vault.getContradictions();
  }
  graph(maxNodes = 40) {
    return this.vault.graph(maxNodes);
  }
  /** Backfill graph edges for claims stored before edges existed. Returns edge count. */
  rebuildGraph(): Promise<number> {
    return this.vault.rebuildRelationships();
  }
  /** One-shot repair for a Vault with 0/sparse links: re-index all claims, then rebuild edges. */
  repairGraph(): Promise<{ indexed: number; links: number }> {
    return this.vault.repairGraph();
  }
  /** True when the knowledge graph is out of sync and should be repaired (0 links, etc.). */
  graphNeedsRepair(): boolean {
    return this.vault.graphNeedsRepair();
  }
  /** Rebuild ONLY the embeddings index (the rebuildable cache) — no edge rebuild. Used on
   *  load to restore the index (which is no longer persisted) without touching saved links. */
  reindexVault(): Promise<number> {
    return this.vault.reindex();
  }
  pendingMissions(): number {
    return this.queue.pending();
  }

  snapshot(): AeonSnapshot {
    return {
      missions: this.queue.snapshot(),
      vault: this.vault.snapshot(),
      reports: [...this.reports.values()],
      proposals: [...this.proposals.values()],
      interests: this.interests,
      seededInterests: [...this.seededInterests],
      understandings: [...this.understandings.values()],
      hypotheses: [...this.hypotheses.values()],
      focus: this.focus,
      insights: [...this.insights.values()],
    };
  }
}
