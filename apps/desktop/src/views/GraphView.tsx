import { useMemo, useState } from "react";

interface GNode {
  id: string;
  statement: string;
  epistemic: string;
  confidence: number;
}
interface GEdge {
  from: string;
  to: string;
  kind: "related" | "corroborates" | "contradicts";
}

const BELIEF_COLOR: Record<string, string> = {
  known: "#3fb950",
  likely: "#2ea9a0",
  possible: "#d29922",
  uncertain: "#8a8f98",
  disputed: "#e5484d",
  unknown: "#6b7078",
};
const EDGE_COLOR: Record<GEdge["kind"], string> = {
  related: "rgba(255,255,255,0.14)",
  corroborates: "rgba(63,185,80,0.5)",
  contradicts: "rgba(229,72,77,0.6)",
};

const W = 620;
const H = 420;

/**
 * A lightweight force-directed view of Aeon's knowledge graph: claims as nodes
 * (colored by belief, sized by confidence), typed edges between them. Deterministic
 * layout computed once per node-set so it doesn't jump as the Vault refreshes.
 */
export function GraphView({ nodes, edges }: { nodes: GNode[]; edges: GEdge[] }) {
  const [hover, setHover] = useState<GNode | null>(null);

  // Recompute layout only when the node/edge SET changes, not every refresh tick.
  const key = useMemo(() => nodes.map((n) => n.id).join("|") + "#" + edges.length, [nodes, edges]);
  const pos = useMemo(() => layout(nodes, edges), [key]); // eslint-disable-line react-hooks/exhaustive-deps

  if (nodes.length === 0) {
    return <p className="help">No knowledge graph yet — dispatch research or turn on autonomous mode, and claims will link up here.</p>;
  }

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="graph-svg" role="img" aria-label="Knowledge graph">
        {edges.map((e, i) => {
          const a = pos.get(e.from);
          const b = pos.get(e.to);
          if (!a || !b) return null;
          return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={EDGE_COLOR[e.kind]} strokeWidth={e.kind === "related" ? 1 : 1.6} />;
        })}
        {nodes.map((n) => {
          const p = pos.get(n.id)!;
          const r = 4 + n.confidence * 7;
          return (
            <circle
              key={n.id}
              cx={p.x}
              cy={p.y}
              r={r}
              fill={BELIEF_COLOR[n.epistemic] ?? BELIEF_COLOR.unknown}
              stroke={hover?.id === n.id ? "#fff" : "rgba(0,0,0,0.3)"}
              strokeWidth={hover?.id === n.id ? 1.6 : 1}
              onMouseEnter={() => setHover(n)}
              onMouseLeave={() => setHover((h) => (h?.id === n.id ? null : h))}
              style={{ cursor: "pointer" }}
            />
          );
        })}
      </svg>
      <div className="graph-caption">
        {hover ? (
          <>
            <span className="graph-belief" style={{ color: BELIEF_COLOR[hover.epistemic] ?? BELIEF_COLOR.unknown }}>{hover.epistemic}</span> ·{" "}
            {Math.round(hover.confidence * 100)}% — {hover.statement}
          </>
        ) : (
          <span className="help">Hover a node to read its claim. Green edges corroborate, red contradict, faint edges relate.</span>
        )}
      </div>
    </div>
  );
}

/** Tiny force-directed layout: circle init → repulsion + edge springs + centering. */
function layout(nodes: GNode[], edges: GEdge[]): Map<string, { x: number; y: number }> {
  const cx = W / 2;
  const cy = H / 2;
  const p = new Map<string, { x: number; y: number; vx: number; vy: number }>();
  nodes.forEach((n, i) => {
    const a = (i / Math.max(1, nodes.length)) * Math.PI * 2;
    p.set(n.id, { x: cx + Math.cos(a) * 150, y: cy + Math.sin(a) * 110, vx: 0, vy: 0 });
  });
  const arr = [...p.values()];
  const ids = [...p.keys()];
  for (let iter = 0; iter < 140; iter++) {
    // Repulsion between all pairs.
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) {
        const a = arr[i]!;
        const b = arr[j]!;
        let dx = a.x - b.x;
        let dy = a.y - b.y;
        let d2 = dx * dx + dy * dy || 0.01;
        const f = 2600 / d2;
        const d = Math.sqrt(d2);
        dx /= d;
        dy /= d;
        a.vx += dx * f;
        a.vy += dy * f;
        b.vx -= dx * f;
        b.vy -= dy * f;
      }
    }
    // Springs along edges.
    for (const e of edges) {
      const a = p.get(e.from);
      const b = p.get(e.to);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const f = (d - 70) * 0.02;
      a.vx += (dx / d) * f;
      a.vy += (dy / d) * f;
      b.vx -= (dx / d) * f;
      b.vy -= (dy / d) * f;
    }
    // Integrate + centering + damping, clamp to viewport.
    for (const n of arr) {
      n.vx += (cx - n.x) * 0.004;
      n.vy += (cy - n.y) * 0.004;
      n.x += Math.max(-12, Math.min(12, n.vx));
      n.y += Math.max(-12, Math.min(12, n.vy));
      n.vx *= 0.82;
      n.vy *= 0.82;
      n.x = Math.max(16, Math.min(W - 16, n.x));
      n.y = Math.max(16, Math.min(H - 16, n.y));
    }
  }
  const out = new Map<string, { x: number; y: number }>();
  ids.forEach((id) => {
    const n = p.get(id)!;
    out.set(id, { x: n.x, y: n.y });
  });
  return out;
}
