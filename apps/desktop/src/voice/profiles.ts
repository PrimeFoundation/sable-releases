/**
 * Per-persona voice profiles. Sable and Aeon are two different minds, so they get
 * two different voices from the neural engine (Supertonic 3): distinct voice ids and
 * pace so they never sound like the same narrator. A profile is the small, engine-
 * agnostic control surface the owner tunes by ear — which voice, and how fast.
 * Persisted per persona.
 */

export type Persona = "sable" | "aeon";

export interface VoiceProfile {
  /** Engine voice id (e.g. Supertonic "F1".."F5", or Kokoro "af_heart"). */
  voice: string;
  /** Speaking rate; 1 = normal, >1 faster, <1 slower. */
  speed: number;
}

/**
 * Distinct starting points — the owner can re-pick by ear.
 * Sable: F1, present and natural pace. Aeon: F3, a touch slower and more measured.
 */
export const DEFAULT_PROFILES: Record<Persona, VoiceProfile> = {
  sable: { voice: "F1", speed: 1.0 },
  aeon: { voice: "F3", speed: 0.96 },
};

function key(p: Persona): string {
  return `sable:voiceProfile:${p}`;
}

function clamp(v: Partial<VoiceProfile>, base: VoiceProfile): VoiceProfile {
  const speed = typeof v.speed === "number" && Number.isFinite(v.speed) ? Math.min(2, Math.max(0.5, v.speed)) : base.speed;
  const voice = typeof v.voice === "string" && v.voice ? v.voice : base.voice;
  return { voice, speed };
}

export function loadProfile(p: Persona): VoiceProfile {
  const base = DEFAULT_PROFILES[p];
  try {
    const raw = localStorage.getItem(key(p));
    if (raw) return clamp(JSON.parse(raw) as Partial<VoiceProfile>, base);
  } catch {
    /* defaults */
  }
  return { ...base };
}

export function loadProfiles(): Record<Persona, VoiceProfile> {
  return { sable: loadProfile("sable"), aeon: loadProfile("aeon") };
}

export function saveProfile(p: Persona, profile: VoiceProfile): void {
  try {
    localStorage.setItem(key(p), JSON.stringify(clamp(profile, DEFAULT_PROFILES[p])));
  } catch {
    /* best effort */
  }
}
