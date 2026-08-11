import { SableMark } from "./icons";
import type { VisualState } from "../state/useVisualState";

/** Kept for back-compat with existing callers. The insignia now takes a VisualState. */
export type PresenceState = VisualState;

/**
 * The Sable insignia — her visual identity, made to reflect real system state.
 * A crimson diamond mark inside concentric geometry that breathes when idle and
 * shifts its motion + glow per state: thinking draws inward, speaking pulses out,
 * researching sweeps the outer ring, Forge/Vault/Memory/Guardians each read
 * distinctly, and error/warning change without becoming alarmist. This is the
 * central anchor; the activity panels are secondary. Every state here is driven by
 * a real event (see useVisualState) — never decorative.
 */
export function SablePresence({ state, size = 132 }: { state: VisualState; size?: number }) {
  return (
    <div
      className={`presence ${state}`}
      style={{ width: size, height: size }}
      role="img"
      aria-label={`Sable is ${ARIA[state] ?? state}`}
    >
      <div className="presence-glow" />
      <span className="presence-ring o" />
      <span className="presence-ring" />
      <span className="presence-ring d" />
      <div className="presence-mark">
        <SableMark size={size * 0.42} />
      </div>
    </div>
  );
}

/** Accessible phrasing per state — visual is never the only channel. */
const ARIA: Record<VisualState, string> = {
  idle: "idle",
  listening: "listening",
  thinking: "thinking",
  speaking: "speaking",
  researching: "researching",
  executing: "running a tool",
  memory: "accessing memory",
  vault: "accessing the knowledge vault",
  forge: "building",
  guardians: "running a security check",
  warning: "reporting a warning",
  error: "reporting an error",
};
