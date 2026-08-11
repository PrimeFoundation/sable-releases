import { useEffect, useRef, useState } from "react";
import type { SableEvent } from "@sable/core";
import { sable } from "../bridge/sable";

/**
 * The Insignia's visual nervous system. This hook subscribes to Sable's REAL event
 * bus and derives (a) a single dominant VisualState for the central insignia and
 * (b) the set of currently-active HUD activities for the floating panels. It never
 * fabricates activity — every state comes from an actual event or a live voice
 * signal, so the interface is alive because Sable is, not because of decoration.
 *
 * Design: one place owns the mapping (not scattered through components). It reuses
 * the existing EventBus (no new event names). Ephemeral activities self-expire via
 * per-kind timers — no polling loop.
 */

export type VisualState =
  | "idle"
  | "listening"
  | "thinking"
  | "speaking"
  | "researching"
  | "executing"
  | "memory"
  | "vault"
  | "forge"
  | "guardians"
  | "warning"
  | "error";

export type ActivityKind = "cognition" | "research" | "tool" | "memory" | "vault" | "forge" | "guardians";

export interface HudActivity {
  kind: ActivityKind;
  label: string;
  status?: string;
  progress?: number; // 0..1 when known
  startedAt: number;
}

interface VoiceSignal {
  speaking: boolean;
  listening: boolean;
}

// How long a "moment" activity (no explicit end event) stays lit.
const EPHEMERAL_MS: Partial<Record<ActivityKind, number>> = {
  memory: 2200,
  vault: 2200,
  forge: 3500,
  guardians: 4000,
};

export function useVisualState(voice: VoiceSignal): { visualState: VisualState; activities: HudActivity[] } {
  const [activities, setActivities] = useState<HudActivity[]>([]);
  const [errored, setErrored] = useState(false);
  const map = useRef(new Map<ActivityKind, HudActivity>());
  const timers = useRef(new Map<ActivityKind, ReturnType<typeof setTimeout>>());
  const errTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const sync = () => setActivities([...map.current.values()].sort((a, b) => a.startedAt - b.startedAt));

    const clearTimer = (k: ActivityKind) => {
      const t = timers.current.get(k);
      if (t) {
        clearTimeout(t);
        timers.current.delete(k);
      }
    };
    const start = (k: ActivityKind, a: Omit<HudActivity, "kind" | "startedAt">) => {
      clearTimer(k);
      const existing = map.current.get(k);
      map.current.set(k, { kind: k, startedAt: existing?.startedAt ?? Date.now(), ...a });
      const ttl = EPHEMERAL_MS[k];
      if (ttl) timers.current.set(k, setTimeout(() => end(k), ttl));
      sync();
    };
    const end = (k: ActivityKind) => {
      clearTimer(k);
      if (map.current.delete(k)) sync();
    };

    const off = sable.events.onAny((e: SableEvent) => {
      const p = (e.payload ?? {}) as Record<string, unknown>;
      switch (e.type) {
        case "MODEL_REQUEST":
          start("cognition", { label: "Cognition", status: "Thinking" });
          break;
        case "MODEL_RESPONSE":
        case "ERROR":
          end("cognition");
          if (e.type === "ERROR") {
            setErrored(true);
            if (errTimer.current) clearTimeout(errTimer.current);
            errTimer.current = setTimeout(() => setErrored(false), 4000);
          }
          break;
        case "TOOL_STARTED":
          start("tool", { label: "Executing", status: String(p.tool ?? "tool") });
          break;
        case "TOOL_COMPLETED":
        case "TOOL_FAILED":
          end("tool");
          break;
        case "RESEARCH_STARTED":
          start("research", { label: "Research", status: "Starting", progress: 0 });
          break;
        case "RESEARCH_PROGRESS":
          start("research", {
            label: "Research",
            status: typeof p.stage === "string" ? p.stage : "Working",
            progress: typeof p.pct === "number" ? Math.max(0, Math.min(1, p.pct > 1 ? p.pct / 100 : p.pct)) : undefined,
          });
          break;
        case "RESEARCH_COMPLETED":
        case "RESEARCH_BLOCKED":
          end("research");
          break;
        case "MEMORY_STORED":
        case "MEMORY_RETRIEVED":
          start("memory", { label: "Memory", status: e.type === "MEMORY_STORED" ? "Storing" : "Recalling" });
          break;
        case "KNOWLEDGE_RETRIEVED":
          start("vault", { label: "Vault", status: "Accessing" });
          break;
        case "SELF_MOD_PROPOSED":
        case "SELF_MOD_APPLIED":
        case "DEPLOY_APPLIED":
          start("forge", { label: "Forge", status: e.type === "DEPLOY_APPLIED" ? "Deploying" : "Building" });
          break;
        case "SENTINEL_ISSUE":
          start("guardians", { label: "Guardians", status: "Checking" });
          break;
        default:
          break;
      }
    });

    return () => {
      off();
      timers.current.forEach((t) => clearTimeout(t));
      timers.current.clear();
      if (errTimer.current) clearTimeout(errTimer.current);
    };
  }, []);

  const visualState = deriveState(activities, voice, errored);
  return { visualState, activities };
}

/** Deterministic, priority-ordered mapping of live signals → one insignia state. */
function deriveState(activities: HudActivity[], voice: VoiceSignal, errored: boolean): VisualState {
  const kinds = new Set(activities.map((a) => a.kind));
  // Security / errors first (future: guardians lockdown outranks all).
  if (kinds.has("guardians")) return "guardians";
  if (errored) return "error";
  // Active user interaction.
  if (voice.speaking) return "speaking";
  if (voice.listening) return "listening";
  // System actions, most-informative first.
  if (kinds.has("cognition")) return "thinking";
  if (kinds.has("forge")) return "forge";
  if (kinds.has("tool")) return "executing";
  if (kinds.has("research")) return "researching";
  if (kinds.has("vault")) return "vault";
  if (kinds.has("memory")) return "memory";
  return "idle";
}
