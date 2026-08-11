import { useMemo } from "react";
import { SableMark } from "./icons";
import type { VisualState, HudActivity } from "../state/useVisualState";

/**
 * The Core HUD — Sable's cinematic centerpiece. A large concentric-ring insignia
 * built around her crimson diamond mark, with live technical readouts and rings
 * that react to real system state (via useVisualState). Inspired by the density +
 * geometry of a technological core display, but rendered as Sable's OWN identity
 * (crimson, her mark) — not a clone of anyone's HUD.
 *
 * Motion is CSS-transform only (GPU compositor) and pauses under reduced-motion.
 */

const STATE_WORD: Record<VisualState, string> = {
  idle: "STANDBY",
  listening: "LISTENING",
  thinking: "PROCESSING",
  speaking: "SPEAKING",
  researching: "RESEARCHING",
  executing: "EXECUTING",
  memory: "RECALLING",
  vault: "VAULT ACCESS",
  forge: "FORGE ACTIVE",
  guardians: "GUARDIANS",
  warning: "WARNING",
  error: "ERROR",
};

// Evenly spaced tick marks around a circle.
function ticks(count: number, r: number, len: number, cx = 500, cy = 500) {
  return Array.from({ length: count }, (_, i) => {
    const a = (i / count) * Math.PI * 2 - Math.PI / 2;
    const x1 = cx + Math.cos(a) * r;
    const y1 = cy + Math.sin(a) * r;
    const x2 = cx + Math.cos(a) * (r - len);
    const y2 = cy + Math.sin(a) * (r - len);
    return { x1, y1, x2, y2, i };
  });
}

// An SVG arc path spanning [start,end] degrees at radius r.
function arc(r: number, start: number, end: number, cx = 500, cy = 500) {
  const s = ((start - 90) * Math.PI) / 180;
  const e = ((end - 90) * Math.PI) / 180;
  const x1 = cx + Math.cos(s) * r;
  const y1 = cy + Math.sin(s) * r;
  const x2 = cx + Math.cos(e) * r;
  const y2 = cy + Math.sin(e) * r;
  const large = end - start > 180 ? 1 : 0;
  return `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`;
}

interface Props {
  visualState: VisualState;
  activities: HudActivity[];
}

export function CoreHud({ visualState, activities }: Props) {
  const outerTicks = useMemo(() => ticks(72, 470, 14), []);
  const innerTicks = useMemo(() => ticks(120, 250, 8), []);
  const midTicks = useMemo(() => ticks(48, 355, 10), []);

  const activeCount = activities.length;

  return (
    <div className={`corehud state-${visualState}`}>
      <svg className="corehud-svg" viewBox="0 0 1000 1000" role="img" aria-label={`Sable core — ${STATE_WORD[visualState]}`}>
        {/* Static outer frame */}
        <circle className="ch-ring faint" cx="500" cy="500" r="486" />
        <g className="ch-ticks">
          {outerTicks.map((t) => (
            <line key={t.i} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} className={t.i % 6 === 0 ? "ch-tick major" : "ch-tick"} />
          ))}
        </g>

        {/* Outer slow-rotating ring with segmented arcs */}
        <g className="ch-rot slow">
          <path className="ch-arc" d={arc(430, 8, 76)} />
          <path className="ch-arc" d={arc(430, 128, 165)} />
          <path className="ch-arc dim" d={arc(430, 195, 320)} />
          <circle className="ch-node" cx="500" cy="70" r="5" />
        </g>

        {/* Mid counter-rotating ring with blocks */}
        <g className="ch-rot mid-rev">
          <circle className="ch-ring" cx="500" cy="500" r="355" />
          {midTicks.map((t) => (
            <line key={t.i} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} className="ch-tick" />
          ))}
          <path className="ch-arc bold" d={arc(355, 20, 70)} />
          <path className="ch-arc bold" d={arc(355, 210, 250)} />
        </g>

        {/* Activity ring — arcs light up per live activity */}
        <g className="ch-rot fast">
          <circle className="ch-ring dim" cx="500" cy="500" r="300" />
          {Array.from({ length: Math.min(activeCount, 6) }).map((_, i) => (
            <path key={i} className="ch-arc live" d={arc(300, i * 60 + 6, i * 60 + 48)} />
          ))}
        </g>

        {/* Inner dense ticks */}
        <g className="ch-rot slow-rev">
          {innerTicks.map((t) => (
            <line key={t.i} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} className="ch-tick fine" />
          ))}
        </g>

        {/* Core disc */}
        <circle className="ch-core-disc" cx="500" cy="500" r="185" />
        <circle className="ch-core-edge" cx="500" cy="500" r="185" />
      </svg>

      {/* The living core — Sable's mark + current state word */}
      <div className="corehud-core">
        <div className="ch-core-glow" />
        <SableMark size={132} />
        <div className="ch-state">{STATE_WORD[visualState]}</div>
      </div>
    </div>
  );
}
