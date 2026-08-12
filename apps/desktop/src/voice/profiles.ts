/**
 * Per-persona voice profiles. Sable and Aeon are two different minds, so they get
 * two different voices — the same bundled 904-speaker model, but distinct speaker
 * indices and expressiveness so they never sound like the same narrator.
 *
 * A profile is the full Piper control surface the owner tunes by ear (only the
 * owner can judge "perfect"): which speaker, how fast, how expressive (noise_scale),
 * how natural the cadence (noise_w), and how long the pauses between sentences.
 * Persisted per persona; Sable's speaker seeds from the legacy single-voice setting
 * so no one loses the voice they already picked.
 */

export type Persona = "sable" | "aeon";

export interface VoiceProfile {
  /** Speaker index into the multi-speaker model. */
  speaker: number;
  /** Speaking rate; 1 = normal, >1 faster, <1 slower. */
  rate: number;
  /** Expressiveness / variability (piper noise_scale). */
  noiseScale: number;
  /** Cadence naturalness (piper noise_w). */
  noiseW: number;
  /** Seconds of silence between sentences. */
  sentenceSilence: number;
}

/**
 * Distinct starting points, not final answers — the owner dials these in.
 * Sable: present, a touch warmer and more expressive, normal pace.
 * Aeon: calmer and slower, a little more measured, longer breaths between thoughts.
 */
export const DEFAULT_PROFILES: Record<Persona, VoiceProfile> = {
  sable: { speaker: 0, rate: 1.0, noiseScale: 0.4, noiseW: 0.5, sentenceSilence: 0.3 },
  aeon: { speaker: 64, rate: 0.94, noiseScale: 0.32, noiseW: 0.6, sentenceSilence: 0.45 },
};

function key(p: Persona): string {
  return `sable:voiceProfile:${p}`;
}

function clampProfile(v: Partial<VoiceProfile>, base: VoiceProfile): VoiceProfile {
  const num = (x: unknown, fallback: number) => (typeof x === "number" && Number.isFinite(x) ? x : fallback);
  return {
    speaker: Math.max(0, Math.floor(num(v.speaker, base.speaker))),
    rate: Math.min(2, Math.max(0.5, num(v.rate, base.rate))),
    noiseScale: Math.min(1.5, Math.max(0, num(v.noiseScale, base.noiseScale))),
    noiseW: Math.min(1.5, Math.max(0, num(v.noiseW, base.noiseW))),
    sentenceSilence: Math.min(2, Math.max(0, num(v.sentenceSilence, base.sentenceSilence))),
  };
}

export function loadProfile(p: Persona): VoiceProfile {
  const base = DEFAULT_PROFILES[p];
  try {
    const raw = localStorage.getItem(key(p));
    if (raw) return clampProfile(JSON.parse(raw) as Partial<VoiceProfile>, base);
  } catch {
    /* fall through to defaults */
  }
  // No stored profile yet. For Sable, inherit the legacy single-voice speaker pick
  // so upgrading never silently changes the voice the owner already chose.
  if (p === "sable") {
    const legacy = Number(localStorage.getItem("sable:voiceSpeaker"));
    if (Number.isFinite(legacy) && legacy > 0) return { ...base, speaker: Math.floor(legacy) };
  }
  return { ...base };
}

export function loadProfiles(): Record<Persona, VoiceProfile> {
  return { sable: loadProfile("sable"), aeon: loadProfile("aeon") };
}

export function saveProfile(p: Persona, profile: VoiceProfile): void {
  try {
    localStorage.setItem(key(p), JSON.stringify(clampProfile(profile, DEFAULT_PROFILES[p])));
    // Keep the legacy key in sync for Sable so any old reader still agrees.
    if (p === "sable") localStorage.setItem("sable:voiceSpeaker", String(profile.speaker));
  } catch {
    /* best effort */
  }
}
