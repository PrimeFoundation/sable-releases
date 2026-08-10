import { SableMark } from "./icons";

export type PresenceState = "idle" | "listening" | "speaking";

/**
 * Sable's on-screen presence — a diamond entity that breathes when idle, holds a
 * steady glow while listening, and pulses outward while speaking. This is Sable
 * made visible: always there, quietly alive.
 */
export function SablePresence({ state, size = 132 }: { state: PresenceState; size?: number }) {
  return (
    <div className={`presence ${state}`} style={{ width: size, height: size }}>
      <div className="presence-glow" />
      <span className="presence-ring" />
      <span className="presence-ring d" />
      <div className="presence-mark">
        <SableMark size={size * 0.42} />
      </div>
    </div>
  );
}
