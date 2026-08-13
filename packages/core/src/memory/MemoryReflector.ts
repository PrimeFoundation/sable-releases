import type { ModelRequest } from "@sable/shared";
import type { ModelProvider } from "../models/ModelProvider.js";
import type { EventBus } from "../events/EventBus.js";
import type { Logger } from "../logging/Logger.js";
import { MEMORY_CATEGORIES, type MemoryCategory, type MemorySystem } from "./MemorySystem.js";
import type { Visibility } from "../profiles/ProfileManager.js";

const EXTRACT_SYSTEM =
  "You are Sable's memory subsystem. From one exchange, extract durable, reusable " +
  "things about the USER worth remembering long-term, each tagged with a category and a visibility.\n" +
  "Categories: identity, preference, goal, project, relationship, event, skill, fact.\n" +
  "Visibility — how sensitive the item is:\n" +
  "  public = safe for anyone to know (e.g. first name, birthday, general interests)\n" +
  "  private = ordinary personal info (default)\n" +
  "  sensitive = must be protected (home address, phone, financial, health, credentials, precise location)\n" +
  "STRICT RULES:\n" +
  "- Only record what the USER explicitly stated. Never infer, guess, generalize, or rephrase into a different meaning.\n" +
  "- Copy specifics faithfully. Prefer the user's own wording.\n" +
  "- Ignore small talk and one-off questions. But DO record durable facts the user is deliberately teaching or correcting — INCLUDING facts they establish about you (Sable) or the system, e.g. naming a component, defining a relationship, or stating how you are configured (tag these 'fact' or 'identity'). Never record Sable's OWN generated statements — only what the USER asserts.\n" +
  "- Deduplicate: do not emit two items that mean the same thing.\n" +
  '- When unsure about visibility, choose the more protective level.\n' +
  'Output ONLY a JSON array like {"category":"preference","text":"...","visibility":"private"} (max 8). ' +
  "If nothing qualifies, output [].";

const MAX_PER_TURN = 8;
const MAX_FACT_LEN = 240;

// Stems that are UNAMBIGUOUSLY sensitive: any word starting with them is still
// sensitive, so we match with a trailing `\w*` to catch inflected/derived forms
// (diagnosis/diagnostic/diagnosed, prescription/prescribed, medication/medical,
// passports, driver's licence). No benign English word begins with these.
const SENSITIVE_STEMS = [
  "diagnos", // diagnosis, diagnostic, diagnosed
  "prescri", // prescription, prescribe, prescribed
  "medic", // medical, medication, medicine
  "passport",
  "passphrase",
  "password",
  "driver.?s? licen", // driver's license, drivers licence
];

// Whole-word terms: these have benign superwords, so matching a longer word that
// merely STARTS with them would misfire (secret→secretary, bank→embankment,
// pin→pinball, postal→...). Anchor both sides with `\b` to require a full word.
const SENSITIVE_WORDS = [
  "address",
  "street",
  "apt",
  "apartment",
  "zip ?code",
  "postal",
  "ssn",
  "social security",
  "credit card",
  "debit card",
  "bank",
  "account (?:number|no)",
  "routing number",
  "pin",
  "api key",
  "secret",
  "phone number",
];

/** Patterns that force `sensitive` regardless of what the model tagged. */
const SENSITIVE_PATTERN = new RegExp(
  `(?:\\b(?:${SENSITIVE_STEMS.join("|")})\\w*)` + // suffix-matched sensitive stems
    `|(?:\\b(?:${SENSITIVE_WORDS.join("|")})\\b)` + // whole-word sensitive terms
    `|(?:\\d{3}[-.\\s]?\\d{3}[-.\\s]?\\d{4})`, // phone-number-shaped digit runs
  "i",
);

export function classifyVisibility(text: string, modelChoice?: string): Visibility {
  // Nothing is ever made public automatically. The owner's ONLY shareable fact
  // is their explicit public statement (see SableCore.getPublicBio). Learned
  // memory is private by default, or sensitive when it matches protected data.
  if (SENSITIVE_PATTERN.test(text)) return "sensitive";
  if (modelChoice === "sensitive") return "sensitive";
  return "private";
}

export interface ExtractedMemory {
  category: MemoryCategory;
  text: string;
  visibility: Visibility;
}

/**
 * The heart of Sable "learning on its own": after each exchange, it quietly asks
 * the model what — if anything — is worth remembering about the user, and files
 * it in long-term memory. Runs fire-and-forget so it never delays a response,
 * and fails silently so a bad extraction never harms the conversation.
 */
export class MemoryReflector {
  private inFlight = false;

  constructor(
    private readonly getProvider: () => ModelProvider,
    private readonly memory: MemorySystem,
    private readonly events: EventBus,
    private readonly logger: Logger,
  ) {}

  async reflect(
    userText: string,
    assistantText: string,
    traceId?: string,
    profileId?: string,
  ): Promise<number> {
    const provider = this.getProvider();
    // The mock has no real comprehension; don't fabricate memories from it.
    if (provider.info.demo) return 0;
    if (this.inFlight) return 0; // serialize; skip overlapping reflections
    if (userText.trim().length < 4) return 0;

    this.inFlight = true;
    try {
      const req: ModelRequest = {
        system: EXTRACT_SYSTEM,
        messages: [
          {
            role: "user",
            content: `USER said: "${userText}"\nSABLE replied: "${assistantText}"\n\nReturn the JSON array of durable facts about the USER.`,
          },
        ],
        temperature: 0,
        maxTokens: 300,
      };
      const res = await provider.complete(req);
      const extracted = parseEntries(res.content);

      let learned = 0;
      for (const item of extracted) {
        if (await this.memory.addMemory(item.text, { category: item.category, visibility: item.visibility, profileId, source: "reflection" })) {
          learned++;
          this.events.emit(
            "MEMORY_STORED",
            { fact: item.text, category: item.category, visibility: item.visibility },
            traceId,
          );
        }
      }
      if (learned > 0) this.logger.info("memory.learned", { count: learned });
      return learned;
    } catch (err) {
      this.logger.warn("memory.reflect_failed", { error: err instanceof Error ? err.message : String(err) });
      return 0;
    } finally {
      this.inFlight = false;
    }
  }
}

function normalizeCategory(c?: string): MemoryCategory {
  const v = (c ?? "").toLowerCase().trim() as MemoryCategory;
  return MEMORY_CATEGORIES.includes(v) ? v : "other";
}

/**
 * Leniently pull categorized memories out of a model response. Accepts either
 * objects ({category, text}) or bare strings (categorized as "fact"), so it
 * tolerates the imperfect JSON a small local model sometimes emits.
 */
export function parseEntries(raw: string): ExtractedMemory[] {
  const start = raw.indexOf("[");
  const end = raw.lastIndexOf("]");
  if (start === -1 || end === -1 || end < start) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const out: ExtractedMemory[] = [];
  for (const item of parsed) {
    let text: string | undefined;
    let category: string | undefined;
    let visibility: string | undefined;
    if (typeof item === "string") {
      text = item;
      category = "fact";
    } else if (item && typeof item === "object") {
      const o = item as Record<string, unknown>;
      if (typeof o.text === "string") {
        text = o.text;
        if (typeof o.category === "string") category = o.category;
        if (typeof o.visibility === "string") visibility = o.visibility;
      }
    }
    if (!text) continue;
    const t = text.trim();
    if (!t || t.length > MAX_FACT_LEN) continue;
    out.push({ text: t, category: normalizeCategory(category), visibility: classifyVisibility(t, visibility) });
    if (out.length >= MAX_PER_TURN) break;
  }
  return out;
}
