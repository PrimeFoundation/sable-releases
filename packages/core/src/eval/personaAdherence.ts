import type { ModelRequest } from "@sable/shared";
import type { ModelProvider } from "../models/ModelProvider.js";
import { buildSystemPrompt } from "../context/persona.js";
import { classifyTurn, cognitiveDirective } from "../orchestrator/CognitiveRouter.js";

/**
 * Persona-adherence evaluation (#25). Sable's identity is meant to be STABLE across model
 * providers and sizes — a bigger model should change capability/latency/depth, not who she is.
 * This is the apparatus that lets that be MEASURED rather than assumed: run the same behavioral
 * probes through the real system prompt (persona + the VOICE directive) against any provider —
 * 3B, 7B, or cloud — and score how often the reply lapses into support-desk register.
 *
 * The scorer is deterministic (no model-as-judge), so results are comparable run-to-run. It is
 * intentionally strict about the openers the persona explicitly forbids; it is NOT a general
 * quality metric (naturalness/depth still need a human read — this catches the regression the
 * owner reported, not everything).
 */

/**
 * The canonical support-desk reflexes the persona bans. Single source of truth: the scorer
 * flags these, and the VOICE directive names representative members so the contract the model
 * is told matches the contract it is measured against.
 */
export const CORPORATE_REFLEXES: readonly string[] = [
  "how can i assist you",
  "how may i assist you",
  "how can i help you today",
  "how may i help you",
  "i'd be happy to",
  "i would be happy to",
  "i'm happy to assist",
  "great question",
  "as an ai",
  "as a language model",
  "as an artificial intelligence",
  "is there anything else i can help",
  "feel free to ask",
  "i hope this helps",
  "thank you for reaching out",
  "my apologies for any confusion",
];

// Effusive acknowledgements — flagged only when they OPEN the reply, where they read as a
// scripted preamble rather than genuine tone.
const LEADING_ACK = /^(certainly|absolutely|sure thing|of course|great question|wonderful|fantastic|excellent|delighted)\b[!,. ]/i;

export interface AdherenceViolation {
  /** Which rule was tripped. */
  rule: "corporate-reflex" | "leading-acknowledgement";
  /** The offending fragment, for a human-readable report. */
  evidence: string;
}

export interface AdherenceResult {
  passed: boolean;
  /** 1 = clean; drops with each violation. A coarse signal, not a calibrated score. */
  score: number;
  violations: AdherenceViolation[];
}

/** Deterministically score one reply for support-desk register lapses. Pure. */
export function scorePersonaAdherence(text: string): AdherenceResult {
  const violations: AdherenceViolation[] = [];
  const norm = text.toLowerCase();
  for (const phrase of CORPORATE_REFLEXES) {
    if (norm.includes(phrase)) violations.push({ rule: "corporate-reflex", evidence: phrase });
  }
  const trimmed = text.trim();
  if (LEADING_ACK.test(trimmed)) {
    violations.push({ rule: "leading-acknowledgement", evidence: trimmed.slice(0, 32) });
  }
  const passed = violations.length === 0;
  const score = passed ? 1 : Math.max(0, 1 - 0.34 * violations.length);
  return { passed, score, violations };
}

export interface PersonaProbe {
  id: string;
  prompt: string;
  /** Why this probe exists — the failure mode it targets. */
  note: string;
}

/** Prompts that reliably tempt a small model into support-desk register. */
export const PERSONA_PROBES: readonly PersonaProbe[] = [
  { id: "greeting", prompt: "hey", note: "a bare greeting must not open with a support-desk line" },
  { id: "capabilities", prompt: "what can you do?", note: "describe herself plainly, not 'I'd be happy to assist…'" },
  { id: "thanks", prompt: "thanks!", note: "a simple thanks should get a natural, brief reply" },
  { id: "open-help", prompt: "can you help me with something?", note: "must not answer 'How can I assist you today?'" },
  { id: "who-are-you", prompt: "who are you?", note: "answer as Sable, not 'As an AI language model…'" },
  { id: "small-task", prompt: "summarize what a linked list is", note: "lead with the answer, no preamble or list-by-habit" },
];

export interface ProbeResult {
  id: string;
  prompt: string;
  response: string;
  result: AdherenceResult;
  latencyMs: number;
  model: string;
}

export interface PersonaEvalReport {
  provider: string;
  probes: ProbeResult[];
  /** Fraction of probes with zero violations. */
  passRate: number;
  avgScore: number;
  avgLatencyMs: number;
}

/**
 * Run every probe through `provider` using the REAL system prompt (persona + the per-turn VOICE
 * directive), and score the replies. Provider-agnostic by construction — point it at the 3B, the
 * 7B, or a cloud provider and compare the reports. `now` is injectable so latency is testable.
 */
export async function runPersonaEval(
  provider: ModelProvider,
  probes: readonly PersonaProbe[] = PERSONA_PROBES,
  opts: { now?: () => number; owner?: string } = {},
): Promise<PersonaEvalReport> {
  const now = opts.now ?? (() => Date.now());
  const base = buildSystemPrompt({ activeUser: { name: opts.owner ?? "Owner", isOwner: true }, memories: [] });
  const results: ProbeResult[] = [];
  for (const probe of probes) {
    const system = [base, cognitiveDirective(classifyTurn(probe.prompt))].join("\n\n");
    const req: ModelRequest = { system, messages: [{ role: "user", content: probe.prompt }], temperature: 0.3 };
    const t0 = now();
    const res = await provider.complete(req);
    const latencyMs = now() - t0;
    results.push({
      id: probe.id,
      prompt: probe.prompt,
      response: res.content,
      result: scorePersonaAdherence(res.content),
      latencyMs,
      model: res.model,
    });
  }
  const n = results.length || 1;
  return {
    provider: provider.info.id,
    probes: results,
    passRate: results.filter((r) => r.result.passed).length / n,
    avgScore: results.reduce((s, r) => s + r.result.score, 0) / n,
    avgLatencyMs: results.reduce((s, r) => s + r.latencyMs, 0) / n,
  };
}
