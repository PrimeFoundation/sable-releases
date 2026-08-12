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

export interface CognitivePlan {
  complexity: Complexity;
  /** Objective is clear and method is delegated to Sable — she should DELIVER, not ask. */
  initiative: boolean;
  /** Acting would be consequential/irreversible/external — authority gating still applies. */
  consequential: boolean;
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

  // Route depth up for anything above simple, and for initiative requests (which the owner
  // has explicitly delegated and expects delivered well).
  const tier: ModelTier = complexity === "simple" && !initiative ? "light" : "strong";

  return { complexity, initiative, consequential, tier, reasons };
}
