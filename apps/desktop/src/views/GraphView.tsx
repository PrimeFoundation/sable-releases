import { useMemo, useState } from "react";

interface GNode {
  id: string;
  statement: string;
  epistemic: string;
  confidence: number;
  freshness?: string;
  evidence?: string;
  sources?: { title: string; url?: string; type?: string }[];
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
  related: "rgba(255,255,255,0.13)",
  corroborates: "rgba(63,185,80,0.55)",
  contradicts: "rgba(229,72,77,0.7)",
};
const KIND_LABEL: Record<GEdge["kind"], string> = {
  related: "relates to",
  corroborates: "corroborates",
  contradicts: "contradicts",
};

const W = 620;
const H = 420;

/**
 * Interactive force-directed view of Aeon's knowledge graph. Nodes = claims
 * (colored by belief, sized by confidence); typed edges connect them. Click a
 * node to pin a detail panel — its claim, confidence, freshness, evidence,
 * sources, and everything it connects to (and how). Hover for a quick preview.
 */
export function GraphView({ nodes, edges }: { nodes: GNode[]; edges: GEdge[] }) {
  const [hover, setHover] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);

  const key = useMemo(() => nodes.map((n) => n.id).join("|") + "#" + edges.length, [nodes, edges]);
  const pos = useMemo(() => layout(nodes, edges), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const activeId = hover ?? pinned;
  const active = activeId ? byId.get(activeId) : null;

  // Neighbors of the active node, with the edge kind — the "what it connects to".
  const connections = useMemo(() => {
    if (!activeId) return [];
    const out: { node: GNode; kind: GEdge["kind"] }[] = [];
    for (const e of edges) {
      const otherId = e.from === activeId ? e.to : e.to === activeId ? e.from : null;
      if (!otherId) continue;
      const n = byId.get(otherId);
      if (n) out.push({ node: n, kind: e.kind });
    }
    // corroborates/contradicts first, then related.
    return out.sort((a, b) => (a.kind === "related" ? 1 : 0) - (b.kind === "related" ? 1 : 0));
  }, [activeId, edges, byId]);
  const neighborIds = useMemo(() => new Set(connections.map((c) => c.node.id)), [connections]);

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
          const touches = activeId && (e.from === activeId || e.to === activeId);
          return (
            <line
              key={i}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke={EDGE_COLOR[e.kind]}
              strokeWidth={touches ? 2.2 : e.kind === "related" ? 1 : 1.5}
              opacity={activeId && !touches ? 0.25 : 1}
            />
          );
        })}
        {nodes.map((n) => {
          const p = pos.get(n.id)!;
          const r = 4 + n.confidence * 7;
          const isActive = n.id === activeId;
          const dim = activeId && !isActive && !neighborIds.has(n.id);
          return (
            <circle
              key={n.id}
              cx={p.x}
              cy={p.y}
              r={isActive ? r + 2 : r}
              fill={BELIEF_COLOR[n.epistemic] ?? BELIEF_COLOR.unknown}
              stroke={isActive ? "#fff" : neighborIds.has(n.id) ? "rgba(255,255,255,0.6)" : "rgba(0,0,0,0.3)"}
              strokeWidth={isActive ? 2 : 1}
              opacity={dim ? 0.25 : 1}
              onMouseEnter={() => setHover(n.id)}
              onMouseLeave={() => setHover((h) => (h === n.id ? null : h))}
              onClick={() => setPinned((p2) => (p2 === n.id ? null : n.id))}
              style={{ cursor: "pointer" }}
            />
          );
        })}
      </svg>

      {active ? (
        <div className="graph-detail">
          <div className="graph-detail-head">
            <span className="graph-belief" style={{ color: BELIEF_COLOR[active.epistemic] ?? BELIEF_COLOR.unknown }}>{active.epistemic}</span>
            <span className="mono" style={{ color: "#3fb950" }}>{Math.round(active.confidence * 100)}%</span>
            {active.freshness && <span className="help">· {active.freshness}</span>}
            {pinned && <button className="linklike" style={{ marginLeft: "auto" }} onClick={() => setPinned(null)}>clear</button>}
          </div>
          <p className="graph-detail-claim">{active.statement}</p>
          {active.evidence && <p className="help">Evidence: {active.evidence}</p>}
          {active.sources && active.sources.length > 0 && (
            <div className="research-sources" style={{ marginTop: 6 }}>
              {active.sources.map((s, i) => (
                <a key={i} className="research-source" href={s.url} target="_blank" rel="noreferrer" title={s.type}>{s.title}</a>
              ))}
            </div>
          )}
          {connections.length > 0 ? (
            <div style={{ marginTop: 8 }}>
              <span className="research-aside-label">Connects to ({connections.length})</span>
              <ul className="research-findings">
                {connections.slice(0, 8).map((c, i) => (
                  <li key={i}>
                    <span style={{ color: EDGE_COLOR[c.kind].replace(/[\d.]+\)$/, "1)"), textTransform: "uppercase", fontSize: 10, marginRight: 6 }}>{KIND_LABEL[c.kind]}</span>
                    {c.node.statement}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="help" style={{ marginTop: 6 }}>No links yet — this claim stands alone in the graph.</p>
          )}
        </div>
      ) : (
        <div className="graph-caption help">
          Hover a node to preview, click to pin its details. Node color = belief, size = confidence. Green edges corroborate, red contradict, faint edges relate.
        </div>
      )}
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
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) {
        const a = arr[i]!;
        const b = arr[j]!;
        let dx = a.x - b.x;
        let dy = a.y - b.y;
        const d2 = dx * dx + dy * dy || 0.01;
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
