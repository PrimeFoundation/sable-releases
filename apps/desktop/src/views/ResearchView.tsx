import { useMemo, useState, type ReactNode } from "react";
import type { ResearchMission, ResearchReport, ImprovementProposal, Contradiction, Understanding, Hypothesis, Insight, Focus, SelfEvent } from "@sable/core";
import { GraphView } from "./GraphView";

/** How each kind of self-history moment reads on the growth timeline. */
const GROWTH_KIND: Record<string, { color: string; label: string }> = {
  milestone: { color: "var(--crimson-bright)", label: "milestone" },
  learned: { color: "var(--ok)", label: "learned" },
  reflection: { color: "var(--hud-accent)", label: "reflection" },
  notable: { color: "var(--warn)", label: "notable" },
};

/** Verdict colors for Aeon's hypotheses — supported (good), refuted (owned), open/unsure. */
const HYP_COLOR: Record<string, string> = {
  open: "var(--warn)",
  supported: "var(--ok)",
  refuted: "var(--crimson-bright)",
  inconclusive: "var(--text-mute)",
};

/** One card in Aeon's mind panel — a titled, counted list that degrades to an empty note. */
function MindCard({ title, count, empty, children }: { title: string; count: number; empty: string; children: ReactNode }) {
  return (
    <div style={{ flex: "1 1 240px", minWidth: 220, display: "flex", flexDirection: "column", background: "var(--panel)", border: "1px solid var(--line)", borderRadius: "var(--r)", padding: "10px 12px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8, flex: "none" }}>
        <span style={{ fontWeight: 600, fontSize: 13 }}>{title}</span>
        <span style={{ color: "var(--text-dim)", fontSize: 12 }}>{count}</span>
      </div>
      {count === 0 ? (
        <p style={{ color: "var(--text-mute)", fontSize: 12, margin: 0 }}>{empty}</p>
      ) : (
        // Its own bounded "terminal": a fixed-height scroll region, so a long list scrolls
        // inside the card instead of stretching the whole page (kinder to layout + scroll).
        <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 260, overflowY: "auto", overflowX: "hidden" }}>{children}</div>
      )}
    </div>
  );
}

interface Props {
  available: boolean;
  online: boolean;
  missions: ResearchMission[];
  reports: ResearchReport[];
  vault: { sources: number; claims: number; contradictions: number; links: number };
  busy: boolean;
  autonomous: boolean;
  active: { missionId: string; question: string; stage: string; pct: number } | null;
  status: { enabled: boolean; pending: number; runsInWindow: number; maxPerWindow: number } | null;
  proposals: ImprovementProposal[];
  flow: { id: number; question: string; text: string; time: number }[];
  contradictions: Contradiction[];
  interests: string[];
  graph: { nodes: { id: string; statement: string; epistemic: string; confidence: number; freshness?: string; evidence?: string; sources?: { title: string; url?: string; type?: string }[] }[]; edges: { from: string; to: string; kind: "related" | "corroborates" | "contradicts" }[] };
  mind: { focus?: Focus; understandings: Understanding[]; hypotheses: Hypothesis[]; insights: Insight[]; trustedClaimIds: string[]; history: SelfEvent[] };
  revisionNotices: { id: string; kind: "claim" | "understanding"; statement: string; at: number }[];
  onDismissRevision: (id: string) => void;
  onPromoteUnderstanding: (id: string, trust: boolean) => void;
  onRepairGraph: () => Promise<{ indexed: number; links: number }>;
  onSetInterests: (list: string[]) => Promise<void>;
  onSetAutonomous: (on: boolean) => Promise<void>;
  onDispatch: (input: { objective: string; question: string; depth?: number }) => Promise<ResearchReport | null>;
  onPropose: (capability: string) => Promise<ImprovementProposal | null>;
  onProposalStatus: (id: string, status: "accepted" | "declined") => void;
}

const STATUS_COLOR: Record<string, string> = {
  done: "#3fb950",
  researching: "#d29922",
  queued: "var(--text-dim)",
  needs_review: "var(--crimson-bright)",
  blocked: "var(--crimson-bright)",
};

/**
 * Aeon's console — dispatch research missions and browse the Knowledge Vault.
 * Owner-only (gated in the nav): this is the window into Sable's brother
 * intelligence. Phase 1 runs a dispatched mission immediately and shows the
 * cited report; autonomous background research arrives in a later phase.
 */
export function ResearchView({ available, online, missions, reports, vault, busy, autonomous, active, status, proposals, flow, contradictions, interests, graph, mind, revisionNotices, onDismissRevision, onPromoteUnderstanding, onRepairGraph, onSetInterests, onSetAutonomous, onDispatch, onPropose, onProposalStatus }: Props) {
  const trustedSet = new Set(mind.trustedClaimIds);
  const isTrusted = (u: Understanding) => u.claimIds.length > 0 && u.claimIds.every((id) => trustedSet.has(id));
  const [repairing, setRepairing] = useState(false);
  // O(1) report lookup by mission (was an O(reports) scan per mission → O(missions×reports)).
  const reportByMission = useMemo(() => {
    const m = new Map<string, ResearchReport>();
    for (const r of reports) if (!m.has(r.missionId)) m.set(r.missionId, r);
    return m;
  }, [reports]);
  // Cap how many subject folders render at once, so a huge backlog can't flood the DOM.
  const subjectGroups = useMemo(() => groupBySubject(missions), [missions]);
  const repairGraph = async () => {
    setRepairing(true);
    try {
      await onRepairGraph();
    } finally {
      setRepairing(false);
    }
  };
  const [objective, setObjective] = useState("");
  const [question, setQuestion] = useState("");
  const [depth, setDepth] = useState(2);
  const [msg, setMsg] = useState("");
  const [capability, setCapability] = useState("");
  const [interestDraft, setInterestDraft] = useState("");
  const addInterest = () => {
    const v = interestDraft.trim();
    if (v && !interests.includes(v)) void onSetInterests([...interests, v]);
    setInterestDraft("");
  };

  const dispatch = async () => {
    if (!question.trim()) return setMsg("Enter a question to research.");
    setMsg("");
    const report = await onDispatch({ objective: objective.trim() || question.trim(), question: question.trim(), depth });
    if (!report) setMsg("Research couldn't complete — see the mission's status below.");
    else {
      setQuestion("");
      setObjective("");
    }
  };

  if (!available) {
    return (
      <>
        <header className="work-head">
          <span className="crumb">Research</span>
          <span className="title">Aeon</span>
        </header>
        <p className="help" style={{ maxWidth: 560, margin: "16px 20px" }}>
          Aeon needs the local embedder to run. Pull it once with{" "}
          <span className="mono">ollama pull nomic-embed-text</span>, then restart.
        </p>
      </>
    );
  }

  return (
    <>
      <header className="work-head" style={{ flexWrap: "wrap", rowGap: 8 }}>
        <span className="title">Research</span>
        <span className="subtitle">Aeon — Sable's research intelligence.</span>
        <span className="pill" title="Aeon's Knowledge Vault">
          {vault.claims} claims · {vault.sources} sources · {vault.links} links
          {vault.contradictions > 0 ? ` · ${vault.contradictions} contradiction${vault.contradictions === 1 ? "" : "s"}` : ""}
        </span>
        {vault.claims > 1 && vault.links === 0 && (
          <button
            className="pill"
            onClick={repairGraph}
            disabled={repairing}
            title="Re-index every claim and rebuild the relationship graph — fixes a Vault showing 0 links."
            style={{ cursor: repairing ? "default" : "pointer", color: "var(--warn)", borderColor: "var(--warn)" }}
          >
            {repairing ? "Repairing graph…" : "Repair graph"}
          </button>
        )}
        {!online && <span className="pill" style={{ color: "var(--crimson-bright)" }}>offline — web research unavailable</span>}
      </header>

      <div className="research-body">
        {revisionNotices.length > 0 && (
          <div style={{ marginBottom: 12, border: "1px solid var(--hud-accent)", borderRadius: "var(--r)", background: "var(--panel)", padding: "8px 12px" }}>
            <div style={{ fontSize: 12, color: "var(--hud-accent)", fontWeight: 600, marginBottom: 6 }}>
              Aeon revised {revisionNotices.length} thing{revisionNotices.length === 1 ? "" : "s"} Sable had relied on
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 150, overflowY: "auto" }}>
              {revisionNotices.slice(0, 20).map((n) => (
                <div key={n.id} style={{ display: "flex", gap: 8, alignItems: "start", fontSize: 12 }}>
                  <span style={{ flex: 1, color: "var(--text-dim)" }}>{n.statement.length > 160 ? `${n.statement.slice(0, 160)}…` : n.statement}</span>
                  <button
                    onClick={() => onDismissRevision(n.id)}
                    title="Dismiss — Sable has noted the update."
                    style={{ flex: "none", cursor: "pointer", background: "none", border: "none", color: "var(--text-mute)", fontSize: 14, lineHeight: 1, padding: 0 }}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
        <p className="help" style={{ maxWidth: 620, marginBottom: 12 }}>
          Aeon is Sable's brother research intelligence. Dispatch a mission and it investigates across web
          sources, synthesizes cited findings, and stores them in the Knowledge Vault with provenance and a
          confidence — all on-device.
        </p>

        <label className="research-auto" title="Aeon works through queued follow-up missions on idle, behind Sable, within budget">
          <input type="checkbox" checked={autonomous} onChange={(e) => void onSetAutonomous(e.target.checked)} disabled={!online} />
          <span>
            <b>Autonomous mode</b> — Aeon researches its own follow-up questions on idle (behind Sable, budgeted).
            {autonomous ? " On." : " Off."}
          </span>
        </label>

        {(active || (status?.enabled && (status.pending > 0 || status.runsInWindow > 0))) && (
          <div className="research-activity">
            <div className="research-activity-live">
              <span className={`research-pulse${active ? " on" : ""}`} />
              {active ? (
                <span className="research-activity-stage">
                  <b>{active.stage}</b> · {active.question}
                </span>
              ) : (
                <span className="research-activity-stage">Idle — waiting for the next slot.</span>
              )}
            </div>
            <div className="research-progress">
              <div className="research-progress-fill" style={{ width: `${active ? active.pct : 0}%` }} />
            </div>
            {status && (
              <div className="research-meters">
                <span className="research-meter">
                  Queue: <b>{status.pending}</b> pending
                </span>
                <span className="research-meter">
                  Budget: <b>{status.runsInWindow}</b>/{status.maxPerWindow} this hour
                </span>
                <span className="research-meter">
                  Vault: <b>{vault.claims}</b> claims · {vault.sources} sources · {vault.links} links
                </span>
              </div>
            )}
            {flow.length > 0 && (
              <div className="research-flow">
                {flow.slice(0, 5).map((f) => (
                  <div key={f.id} className="research-flow-item">
                    <span className="research-flow-dot" /> {f.text}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div style={{ marginBottom: 18 }}>
          <div className="switch-title" style={{ marginBottom: 6 }}>Aeon's mind</div>
          <p className="help" style={{ marginBottom: 10 }}>
            Not just what he's stored — what he's <i>done</i> with it: the thread he's on now, the topics he's
            distilled into understanding, the conjectures he's tested, and the links he's drawn across domains.
          </p>
          {mind.focus ? (
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12, fontSize: 13 }}>
              <span style={{ color: "var(--text-dim)" }}>Thinking about</span>
              <b>{mind.focus.topic}</b>
              <span style={{ flex: "0 0 90px", height: 5, background: "var(--line)", borderRadius: 3, overflow: "hidden" }}>
                <span style={{ display: "block", height: "100%", width: `${Math.min(100, (mind.focus.intensity / 5) * 100)}%`, background: "var(--crimson-bright)" }} />
              </span>
            </div>
          ) : (
            <p style={{ color: "var(--text-mute)", fontSize: 12, marginBottom: 12 }}>No active train of thought right now — he's between threads.</p>
          )}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
            <MindCard title="Understandings" count={mind.understandings.length} empty="Nothing distilled yet.">
              {mind.understandings.slice(0, 30).map((u) => {
                const trusted = isTrusted(u);
                return (
                  <div key={u.id} style={{ fontSize: 12 }}>
                    <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
                      <b>{u.topic}</b>
                      {trusted ? (
                        <button
                          title="Owner-trusted — Sable states this plainly. Click to revoke."
                          onClick={() => onPromoteUnderstanding(u.id, false)}
                          style={{ flex: "none", cursor: "pointer", background: "none", border: "none", color: "var(--ok)", fontSize: 11, padding: 0 }}
                        >
                          ✓ Trusted
                        </button>
                      ) : (
                        <button
                          title="Graduate this understanding to trusted belief — Sable will state it plainly, without hedging."
                          onClick={() => onPromoteUnderstanding(u.id, true)}
                          style={{ flex: "none", cursor: "pointer", background: "none", border: "1px solid var(--line)", borderRadius: "var(--r-sm)", color: "var(--text-dim)", fontSize: 11, padding: "1px 6px" }}
                        >
                          Trust
                        </button>
                      )}
                    </div>
                    <p style={{ margin: "2px 0 0", color: "var(--text-dim)" }}>{u.summary.length > 170 ? `${u.summary.slice(0, 170)}…` : u.summary}</p>
                  </div>
                );
              })}
            </MindCard>
            <MindCard title="Hypotheses" count={mind.hypotheses.length} empty="No conjectures yet.">
              {mind.hypotheses.slice(0, 30).map((h) => (
                <div key={h.id} style={{ fontSize: 12 }}>
                  <span style={{ color: HYP_COLOR[h.status] ?? "var(--text-mute)", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.03em", marginRight: 6 }}>{h.status}</span>
                  <span>{h.statement}</span>
                </div>
              ))}
            </MindCard>
            <MindCard title="Insights" count={mind.insights.length} empty="No cross-domain links yet.">
              {mind.insights.slice(0, 30).map((i) => (
                <div key={i.id} style={{ fontSize: 12 }}>
                  <p style={{ margin: 0 }}>{i.statement}</p>
                  {i.question && <span style={{ color: "var(--text-dim)", fontStyle: "italic" }}>↳ {i.question}</span>}
                </div>
              ))}
            </MindCard>
          </div>

          {mind.history.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <div style={{ fontSize: 12, color: "var(--text-dim)", marginBottom: 6 }}>His growth — how he's changed over time</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, borderLeft: "1px solid var(--line)", paddingLeft: 12, maxHeight: 240, overflowY: "auto" }}>
                {mind.history.slice(0, 40).map((e) => {
                  const k = GROWTH_KIND[e.kind] ?? { color: "var(--text-mute)", label: e.kind };
                  return (
                    <div key={e.id} style={{ fontSize: 12, position: "relative" }}>
                      <span style={{ position: "absolute", left: -17, top: 4, width: 6, height: 6, borderRadius: "50%", background: k.color }} />
                      <span style={{ color: k.color, fontSize: 10, textTransform: "uppercase", letterSpacing: "0.03em", marginRight: 6 }}>{k.label}</span>
                      <span style={{ fontStyle: e.kind === "reflection" ? "italic" : "normal", color: e.kind === "reflection" ? "var(--text)" : "var(--text-dim)" }}>{e.summary}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div style={{ maxWidth: 620, marginBottom: 16 }}>
          <div className="switch-title" style={{ marginBottom: 6 }}>Standing interests</div>
          <p className="help" style={{ marginBottom: 8 }}>
            Subjects Aeon should keep learning about. When idle, it seeds a research thread for each — this is
            how you tell it what to accumulate over time.
          </p>
          <div className="research-chips">
            {interests.map((it) => (
              <span key={it} className="research-chip">
                {it}
                <button className="research-chip-x" onClick={() => void onSetInterests(interests.filter((x) => x !== it))}>×</button>
              </span>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
            <input
              value={interestDraft}
              onChange={(e) => setInterestDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addInterest()}
              placeholder="e.g. AI agent architectures"
              style={{ flex: 1, minWidth: 200 }}
            />
            <button className="btn" onClick={addInterest} disabled={!interestDraft.trim()}>Add interest</button>
          </div>
        </div>

        {graph.nodes.length > 0 && (
          <details className="research-folder" open style={{ maxWidth: 660, marginBottom: 16 }}>
            <summary className="research-folder-head">
              <span className="research-folder-title">Knowledge graph</span>
              <span className="research-folder-meta mono">{graph.nodes.length} nodes · {graph.edges.length} edges</span>
            </summary>
            <div className="research-folder-body" style={{ padding: "12px 14px" }}>
              <GraphView nodes={graph.nodes} edges={graph.edges} />
            </div>
          </details>
        )}

        {contradictions.length > 0 && (
          <div style={{ maxWidth: 620, marginBottom: 16 }}>
            <div className="group-label">Contradictions ({contradictions.length})</div>
            {contradictions.slice(0, 8).map((c) => (
              <div key={c.id} className="research-contradiction">
                <div className="research-contra-side">A · {c.statementA}</div>
                <div className="research-contra-side">B · {c.statementB}</div>
                <span className="research-contra-status mono">{c.status}</span>
              </div>
            ))}
          </div>
        )}

        <div className="field" style={{ maxWidth: 620 }}>
          <label>Question to research</label>
          <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="e.g. How does WebAssembly linear memory work?" />
        </div>
        <div className="field" style={{ maxWidth: 620 }}>
          <label>Objective (optional)</label>
          <input value={objective} onChange={(e) => setObjective(e.target.value)} placeholder="What should this accomplish?" />
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <label className="help" style={{ display: "flex", gap: 6, alignItems: "center" }}>
            Depth
            <select value={depth} onChange={(e) => setDepth(Number(e.target.value))} style={{ padding: "6px 8px" }}>
              <option value={1}>1 · quick</option>
              <option value={2}>2 · multi-source</option>
              <option value={3}>3 · deep</option>
              <option value={4}>4 · review</option>
              <option value={5}>5 · extended</option>
            </select>
          </label>
          <button className="btn primary" onClick={dispatch} disabled={busy || !online}>
            {busy ? "Researching…" : "Dispatch research"}
          </button>
          {msg && <span className="help">{msg}</span>}
        </div>

        <div style={{ marginTop: 22, maxWidth: 620 }}>
          <div className="group-label">Improvement proposals</div>
          <p className="help" style={{ marginBottom: 10 }}>
            Ask Aeon to research how to build or improve a capability. It returns a cited, advisory proposal —
            it never changes code. Implementing one is your decision, through the owner-gated Forge.
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input
              value={capability}
              onChange={(e) => setCapability(e.target.value)}
              placeholder="e.g. faster local vector search"
              style={{ flex: 1, minWidth: 220 }}
            />
            <button
              className="btn"
              disabled={busy || !online || !capability.trim()}
              onClick={() => {
                const c = capability.trim();
                if (c) void onPropose(c).then(() => setCapability(""));
              }}
            >
              {busy ? "Researching…" : "Research improvement"}
            </button>
          </div>
          {proposals.map((p) => (
            <div key={p.id} className="research-mission">
              <div className="research-mission-head">
                <span className="dot" style={{ background: p.status === "accepted" ? "#3fb950" : p.status === "declined" ? "var(--text-dim)" : "var(--crimson)" }} />
                <span className="research-q">{p.capability}</span>
                <span className="research-conf mono">{Math.round(p.confidence * 100)}%</span>
                <span className="research-status mono">{p.status}</span>
              </div>
              <div className="research-report">
                <p className="research-conclusion">{p.rationale}</p>
                {p.approach.length > 0 && (
                  <ul className="research-findings">
                    {p.approach.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                )}
                {p.risks && <p className="help">Risks: {p.risks}</p>}
                {p.status === "proposed" && (
                  <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                    <button className="btn" onClick={() => onProposalStatus(p.id, "accepted")}>Accept (then implement via Forge)</button>
                    <button className="btn" onClick={() => onProposalStatus(p.id, "declined")}>Decline</button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        {missions.length > 0 && (
          <div style={{ marginTop: 20 }}>
            <div className="group-label">Subjects</div>
            {subjectGroups.slice(0, MAX_FOLDERS).map((g) => (
              <ResearchFolder key={g.rootId} group={g} reportByMission={reportByMission} />
            ))}
            {subjectGroups.length > MAX_FOLDERS && (
              <p className="help" style={{ marginTop: 8 }}>+{subjectGroups.length - MAX_FOLDERS} more subject folders not shown</p>
            )}
          </div>
        )}
      </div>
    </>
  );
}

/** Bounds so a large research backlog can't flood the DOM (the cause of Research-tab lag). */
const MAX_FOLDERS = 40;
const MAX_ROWS_PER_FOLDER = 40;

/**
 * One subject folder. Renders its mission rows ONLY when open — a closed folder (the common
 * case with a deep queue) costs zero rows in the DOM. With hundreds of pending missions this
 * is the difference between smooth scrolling and a frozen tab.
 */
function ResearchFolder({ group, reportByMission }: { group: { rootId: string; title: string; missions: ResearchMission[] }; reportByMission: Map<string, ResearchReport> }) {
  const [open, setOpen] = useState(group.missions.length <= 6);
  const done = group.missions.filter((m) => m.status === "done").length;
  return (
    <details className="research-folder" open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary className="research-folder-head">
        <span className="research-folder-title">{group.title}</span>
        <span className="research-folder-meta mono">
          {group.missions.length} mission{group.missions.length === 1 ? "" : "s"} · {done} done
        </span>
      </summary>
      {open && (
        <div className="research-folder-body">
          {group.missions.slice(0, MAX_ROWS_PER_FOLDER).map((m) => (
            <MissionRow key={m.id} mission={m} report={reportByMission.get(m.id)} />
          ))}
          {group.missions.length > MAX_ROWS_PER_FOLDER && (
            <p className="help">+{group.missions.length - MAX_ROWS_PER_FOLDER} more in this subject</p>
          )}
        </div>
      )}
    </details>
  );
}

/** Group missions into subject folders by their research-thread root (the seed). */
function groupBySubject(missions: ResearchMission[]): { rootId: string; title: string; missions: ResearchMission[] }[] {
  const groups = new Map<string, ResearchMission[]>();
  for (const m of missions) {
    const root = m.rootId ?? m.id;
    const arr = groups.get(root);
    if (arr) arr.push(m);
    else groups.set(root, [m]);
  }
  const out = [...groups.entries()].map(([rootId, ms]) => {
    const seed = ms.find((m) => m.id === rootId) ?? ms.find((m) => m.origin !== "aeon") ?? ms[0]!;
    const sorted = [...ms].sort((a, b) => (a.id === rootId ? -1 : b.id === rootId ? 1 : a.createdAt - b.createdAt));
    return { rootId, title: subjectTitle(seed), missions: sorted, last: Math.max(...ms.map((m) => m.createdAt)) };
  });
  out.sort((a, b) => b.last - a.last);
  return out.map(({ rootId, title, missions }) => ({ rootId, title, missions }));
}

function subjectTitle(m: ResearchMission): string {
  const t = (m.objective || m.question || "Research").replace(/^main objective is to (research )?/i, "").trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : "Research";
}

function MissionRow({ mission: m, report: r }: { mission: ResearchMission; report?: ResearchReport }) {
  return (
    <div className="research-mission">
      <div className="research-mission-head">
        <span className="dot" style={{ background: STATUS_COLOR[m.status] ?? "var(--text-dim)" }} />
        <span className="research-q">{m.question}</span>
        {r?.method && <span className="research-method">{r.method}</span>}
        <span className="research-status mono">{m.status}</span>
        {r && <span className="research-conf mono">{Math.round(r.confidence * 100)}%</span>}
      </div>
      {r && (
        <div className="research-report">
          <p className="research-conclusion">{r.conclusion}</p>
          {r.keyFindings.length > 0 && (
            <ul className="research-findings">
              {r.keyFindings.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
          )}
          {r.uncertainty && <p className="help">Uncertainty: {r.uncertainty}</p>}
          {r.openQuestions && r.openQuestions.length > 0 && (
            <div className="research-aside">
              <span className="research-aside-label">Open questions</span>
              <ul className="research-findings">
                {r.openQuestions.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </ul>
            </div>
          )}
          {r.recommendedNext && r.recommendedNext.length > 0 && (
            <div className="research-aside">
              <span className="research-aside-label">Recommended next</span>
              <ul className="research-findings">
                {r.recommendedNext.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </ul>
            </div>
          )}
          {r.sources.length > 0 && (
            <div className="research-sources">
              {r.sources.map((s) => (
                <a key={s.id} className="research-source" href={s.url} target="_blank" rel="noreferrer" title={s.type}>
                  {s.title}
                </a>
              ))}
            </div>
          )}
        </div>
      )}
      {!r && m.stoppedReason && <p className="help" style={{ marginLeft: 18 }}>{m.stoppedReason}</p>}
    </div>
  );
}
