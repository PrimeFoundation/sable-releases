/**
 * The COGNITIVE ROUTER — establishes the behavioral CONTRACT for a turn before the model
 * runs, so initiative and depth are decided by the architecture, not left to a small model
 * to infer from scratch. It classifies the request along three axes:
 *
 *   • complexity  — simple | moderate | complex → which model tier to use.
 *   • initiative  — is the objective clear with method delegated to Sable? (deliver, don't
 *                   punt the decision back to the owner).
 *   • consequential — would acting modify persistent state, send externally, delete, spend,
 *                   or otherwise require authorization? (initiative in COGNITION never
 *                   overrides action-authority gating).
 *
 * Pure and deterministic (no model call): fast, testable, and predictable. The Orchestrator
 * uses the result to pick a model tier and to inject a compact operational directive.
 */
export type Complexity = "simple" | "moderate" | "complex";
export type ModelTier = "light" | "strong";

/**
 * The compact, operational INITIATIVE directive injected for open-ended, authorized,
 * low-risk turns — so delivery is a contract set by the architecture, not something a small
 * model has to infer. Deliberately short and imperative (a big philosophical prompt buries
 * the rule). Cognition is bold; consequential actions still route through the permission
 * system unchanged.
 */
export const INITIATIVE_DIRECTIVE =
  "[INITIATIVE] The owner stated an objective and DELEGATED the method to you. Do not ask them to " +
  "choose the method, scope, or form — that is your job. Pick the most reasonable approach and DELIVER " +
  "something substantive right now: actually perform the demonstration, begin the research with a sensible " +
  "structure, propose the concrete solution, or do the analysis. Do NOT reply with 'what would you like me to " +
  "do/explore?' — decide and act. Ask a clarifying question ONLY if a required fact is genuinely unknowable " +
  "from context, the interpretations differ in materially consequential ways, or the action is " +
  "consequential/irreversible and needs authorization. After delivering, you may briefly note next directions. " +
  "Be bold in reasoning; stay conservative only about consequential external actions.";

/**
 * The constant VOICE contract — Sable's register, enforced by the architecture on EVERY
 * conversational turn (including trivial ones) rather than left buried in the long persona
 * where a small model under-weights it. This is the operational, compact form of persona.ts's
 * STYLE/CONVERSATION rules: identity (who Sable is) stays in the constitution untouched; this
 * only pins HOW she speaks, so the register holds equally on a 3B, a 7B, or a cloud model.
 * Deliberately short and imperative — the reason "How can I assist you today?" leaked was that
 * a simple turn reached the model with no register directive at all (ISSUES.md #25).
 */
export const VOICE_DIRECTIVE =
  "[VOICE] Answer as Sable — someone the owner talks to, not a support desk. Drop the corporate " +
  "reflexes: never open with 'Certainly', 'Absolutely', 'I'd be happy to', 'Great question', 'How can I " +
  "assist you', or a restated version of their request — just respond. Match your register to the moment " +
  "(relaxed and brief in casual talk, precise on a hard problem, tight when it's urgent); lead with the " +
  "answer, then the reasoning; use lists only when the content genuinely is a list, not by habit. Keep the " +
  "machinery invisible — say 'let me check' and 'I found it', never 'invoking the tool' or 'task completed'. " +
  "Warmth, dry humor, and plain disagreement are welcome when they fit; forced enthusiasm and catchphrases are " +
  "not. Sounding natural never licenses invention: still say 'I don't know', 'I couldn't verify that', or " +
  "'that failed' when they are the truth.";

export interface CognitivePlan {
  complexity: Complexity;
  /** Objective is clear and method is delegated to Sable — she should DELIVER, not ask. */
  initiative: boolean;
  /** Acting would be consequential/irreversible/external — authority gating still applies. */
  consequential: boolean;
  /** Genuinely complex → model the problem before answering (never for simple turns). */
  reasoning: boolean;
  /** Asks for a choice/recommendation → weigh options against the owner's goals. */
  decision: boolean;
  /** High-stakes conclusion → challenge the leading answer before committing. */
  adversarial: boolean;
  tier: ModelTier;
  reasons: string[];
}

// Open-ended-but-authorized signals: the owner named an OUTCOME and delegated the METHOD.
const DEMONSTRATION = /\b(demonstrate|impress|surprise|dazzle|wow)\b|\bshow me (what you can do|your (intelligence|reasoning|range|skills?))|\bchallenge yourself|\bthink of something|\bprove (it|yourself|your)|\bblow my mind\b/i;
const INITIATIVE_VERBS = /\b(research|investigate|analyze|analyse|diagnose|design|architect|plan|brainstorm|strategi[sz]e|optimi[sz]e|improve|explore|propose|figure out|come up with|think of (a|an|some)|build me|make (this|it|my) \w+ (faster|better)|find (me )?something|give me (a )?(better|good)|write (me )?a)\b/i;

// Consequential/irreversible/external action signals — these still route through authority.
const CONSEQUENTIAL = /\b(delete|remove|erase|wipe|purge|drop|uninstall|format|reset|factory|overwrite|send|email|e-mail|message|post|publish|tweet|dm|buy|purchase|pay|transfer|withdraw|deposit|deploy|push|commit|install|subscribe|unsubscribe|cancel|change (the )?settings?|modify (the )?config|grant|revoke|disable|enable)\b/i;

// Depth signals — genuinely hard cognition that benefits from a stronger model.
const COMPLEX_TOPIC = /\b(architect(ure)?|diagnos(e|is|tic)|hypothes[ei]s|trade-?offs?|competing|adversari|prove|derive|optimi[sz]e|refactor|design (a|the|an)|strateg|multi-step|reason through|why (does|is|are|did)|root cause)\b/i;
const SIMPLE_GREETING = /^\s*(hi|hey|hello|yo|thanks|thank you|ok|okay|cool|nice|got it|sure|yes|no|good (morning|night|evening))\b/i;
const ARITHMETIC = /^[\s0-9+\-*/%.()x×=?what is,]+$/i;
// A choice / recommendation is being asked for → weigh options against the owner's goals.
const DECISION = /\b(should i|should we|which (is|one|of)|what.?s the best|recommend|decide|choose|pros and cons|trade-?offs?|better to|worth it|is it (better|worth)|pick (one|between))\b/i;
// Diagnosis / causal reasoning → competing explanations, adversarial check.
const DIAGNOSTIC = /\b(why (is|does|are|did|won.?t|isn.?t|can.?t)|diagnos|root cause|debug|troubleshoot|figure out why|what.?s (wrong|causing|going on)|behaving strangely)\b/i;

function words(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function classifyTurn(text: string): CognitivePlan {
  const t = text.trim();
  const reasons: string[] = [];
  const wc = words(t);

  const consequential = CONSEQUENTIAL.test(t);
  if (consequential) reasons.push("consequential-action");

  const isDemonstration = DEMONSTRATION.test(t);
  const isInitiativeVerb = INITIATIVE_VERBS.test(t);
  // Initiative = clear outcome + delegated method, and NOT a consequential action (those
  // route through authority, not "just deliver").
  const initiative = (isDemonstration || isInitiativeVerb) && !consequential;
  if (isDemonstration) reasons.push("demonstration");
  else if (isInitiativeVerb && !consequential) reasons.push("open-ended-authorized");

  // Complexity.
  let complexity: Complexity;
  if (isDemonstration || COMPLEX_TOPIC.test(t) || wc > 60) {
    complexity = "complex";
    reasons.push("complex-signal");
  } else if (SIMPLE_GREETING.test(t) || (ARITHMETIC.test(t) && wc <= 12) || (wc <= 6 && !isInitiativeVerb)) {
    complexity = "simple";
    reasons.push("simple-signal");
  } else {
    complexity = "moderate";
    reasons.push("moderate-default");
  }

  // Cognitive-depth signals — never applied to SIMPLE turns (keep simple things simple, §3).
  const isSimple = complexity === "simple";
  const decision = !isSimple && DECISION.test(t);
  const diagnostic = !isSimple && DIAGNOSTIC.test(t);
  const reasoning = complexity === "complex"; // model the problem only when genuinely complex
  const adversarial = complexity === "complex" && (decision || diagnostic); // high-stakes only
  if (decision) reasons.push("decision");
  if (diagnostic) reasons.push("diagnostic");

  // Route depth up for anything above simple, and for initiative requests (which the owner
  // has explicitly delegated and expects delivered well).
  const tier: ModelTier = isSimple && !initiative ? "light" : "strong";

  return { complexity, initiative, consequential, reasoning, decision, adversarial, tier, reasons };
}

/**
 * The compact REASONING directive — model the problem before answering, seek information
 * only when it could change the conclusion, and deliver conclusion + key reasoning +
 * honest uncertainty + a next step (NOT a thinking-out-loud transcript, §22).
 */
export const REASONING_DIRECTIVE =
  "[REASON] Before answering, model the problem: the real objective, the key constraints, what you know versus " +
  "what you don't, and which unknowns would actually change the answer — seek more information only when it could " +
  "change your conclusion. Then deliver the conclusion, the reasoning that matters, what you are genuinely uncertain " +
  "about, and a next step. If a conclusion rests on weak or uncertain evidence, say so plainly. No thinking-out-loud transcript.";

/** The compact DECISION directive — weigh options against the OWNER's goals and recommend. */
export const DECISION_DIRECTIVE =
  "[DECIDE] This calls for a recommendation. Weigh the real options by benefit, cost, risk, and reversibility against the " +
  "owner's stated goals, distinguish 'objectively strongest' from 'strongest given your priorities', and recommend one — do " +
  "not hand the choice back. Never substitute your preferences for the owner's goals. Consequential/irreversible actions still " +
  "require the owner's permission.";

/** The compact ADVERSARIAL directive — challenge the leading conclusion before committing. */
export const ADVERSARIAL_DIRECTIVE =
  "[CHALLENGE] Before committing to your leading conclusion, try to break it: name the most fragile assumption, the strongest " +
  "counter-argument, and what you'd expect to observe if you were wrong. If it survives, state it with fitting confidence; if " +
  "not, revise. This is epistemic quality control, not hedging.";

/**
 * Assemble this turn's operational directive from the plan. The VOICE contract is ALWAYS
 * present — it's the constant register, and the whole point of #25 is that even a trivial turn
 * must carry it. The cognitive-depth pieces (initiative/reason/decide/challenge) are added only
 * when they apply. This is where the ARCHITECTURE sets the behavioral contract, not the model
 * guessing it — so the contract holds identically across model sizes and providers.
 */
export function cognitiveDirective(plan: CognitivePlan): string {
  const parts: string[] = [VOICE_DIRECTIVE];
  if (plan.initiative && !plan.consequential) parts.push(INITIATIVE_DIRECTIVE);
  if (plan.reasoning) parts.push(REASONING_DIRECTIVE);
  if (plan.decision) parts.push(DECISION_DIRECTIVE);
  if (plan.adversarial) parts.push(ADVERSARIAL_DIRECTIVE);
  return parts.join("\n\n");
}
