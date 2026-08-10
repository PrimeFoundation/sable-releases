import { useState } from "react";
import type { IdentitySummary, ProviderId, SystemStatus } from "@sable/core";
import type { NativeInfo } from "../state/useSable";

const PROVIDERS: { id: ProviderId; label: string; note: string }[] = [
  { id: "ollama", label: "Local · Ollama (recommended)", note: "Private on-device model. No key, no cost, fully offline." },
  { id: "mock", label: "Demo / Mock", note: "Deterministic offline responses." },
  { id: "anthropic", label: "Anthropic (Claude)", note: "Requires an API key. Calls api.anthropic.com." },
  { id: "openai", label: "OpenAI", note: "Requires an API key. Calls api.openai.com." },
  { id: "local", label: "Local (OpenAI-compatible)", note: "LM Studio, vLLM, and similar endpoints." },
];

interface Props {
  status: SystemStatus | null;
  native: NativeInfo | undefined;
  autonomy: string;
  identity: IdentitySummary | null;
  onProvider: (id: ProviderId) => void;
  onConfigure: (id: ProviderId, apiKey: string, model?: string) => void;
  onVerifyOwner: (credential: string) => Promise<boolean>;
  onLock: () => void;
}

function fmtDate(t: number): string {
  return new Date(t).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}

export function SystemView({
  status,
  native,
  autonomy,
  identity,
  onProvider,
  onConfigure,
  onVerifyOwner,
  onLock,
}: Props) {
  const current = (status?.model.provider ?? "mock") as ProviderId;
  const [provider, setProvider] = useState<ProviderId>(current);
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [saved, setSaved] = useState(false);
  const info = PROVIDERS.find((p) => p.id === provider)!;

  const [cred, setCred] = useState("");
  const [authMsg, setAuthMsg] = useState("");
  const verified = identity?.ownerVerified ?? false;
  const unlock = async () => {
    setAuthMsg("");
    const ok = await onVerifyOwner(cred);
    setCred("");
    setAuthMsg(ok ? "" : "Credential rejected.");
  };

  const apply = () => {
    onProvider(provider);
    if (provider !== "mock" && (apiKey || model)) onConfigure(provider, apiKey, model || undefined);
    setSaved(true);
    setTimeout(() => setSaved(false), 1800);
  };

  return (
    <>
      <header className="work-head">
        <span className="crumb">System</span>
        <span className="title">Control Center</span>
      </header>
      <div className="work-body">
        <div className="page">
          <div className="page-title">System</div>
          <p className="page-lead">Configure the intelligence, memory, and behavior of your Sable.</p>

          <div className="group-label">Sable Identity</div>
          <div className="kv">
            <span className="k">Creator</span>
            <span className="v">{identity?.creator?.displayName ?? "—"}</span>
            <span className="k">Owner</span>
            <span className="v">{identity?.owner?.displayName ?? "—"}</span>
            <span className="k">Owner Status</span>
            <span className="v">
              <span className={`dot ${verified ? "ok" : "idle"}`} /> {verified ? "VERIFIED (session)" : "LOCKED"}
            </span>
            <span className="k">Primary Device</span>
            <span className="v">{identity?.device?.name ?? "This Device"}</span>
            <span className="k">Owner Key</span>
            <span className="v">
              <span className="dot ok" /> PROTECTED · <span className="mono">{identity?.owner?.fingerprint ?? "—"}</span>
            </span>
            <span className="k">Created</span>
            <span className="v">{identity?.creator ? fmtDate(identity.creator.createdAt) : "—"}</span>
          </div>

          <div style={{ maxWidth: 520, marginTop: 14 }}>
            {verified ? (
              <button className="btn" onClick={onLock}>
                Lock owner session
              </button>
            ) : (
              <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                <input
                  type="password"
                  placeholder="Owner credential to unlock privileged actions"
                  value={cred}
                  onChange={(e) => setCred(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && unlock()}
                  style={{
                    flex: 1,
                    padding: "9px 12px",
                    borderRadius: "var(--r)",
                    background: "var(--panel-2)",
                    border: "1px solid var(--line-2)",
                    outline: "none",
                  }}
                />
                <button className="btn primary" onClick={unlock}>
                  Unlock
                </button>
              </div>
            )}
            {authMsg && <div className="init-error" style={{ marginTop: 8 }}>{authMsg}</div>}
            <p className="help" style={{ marginTop: 8 }}>
              Unlocking authorizes owner-only actions (memory correction, security changes) for this
              session. Normal conversation never requires it.
            </p>
          </div>

          <div className="group-label">Intelligence</div>
          <div className="field">
            <label>Model Provider</label>
            <select value={provider} onChange={(e) => setProvider(e.target.value as ProviderId)}>
              {PROVIDERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <span className="help">{info.note}</span>
          </div>

          {(provider === "openai" || provider === "anthropic") && (
            <div className="field">
              <label>API Key</label>
              <input
                type="password"
                placeholder="Held in memory only — never written to disk"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
              <span className="help">Kept in memory for this session only. Not persisted, not logged.</span>
            </div>
          )}

          {provider !== "mock" && (
            <div className="field">
              <label>{provider === "ollama" ? "Model" : "Model (optional)"}</label>
              <input
                placeholder={provider === "ollama" ? "qwen2.5:7b" : "leave blank for default"}
                value={model}
                onChange={(e) => setModel(e.target.value)}
              />
              {provider === "ollama" && (
                <span className="help">
                  Any model pulled via <span className="mono">ollama pull</span> (qwen2.5:7b,
                  llama3.1:8b, hermes3, …).
                </span>
              )}
            </div>
          )}

          <button className="btn primary" onClick={apply}>
            {saved ? "Applied ✓" : "Apply"}
          </button>

          <div className="group-label">Memory</div>
          <div className="kv">
            <span className="k">Learned</span>
            <span className="v">{status?.memory.facts ?? 0} entries (permanent)</span>
            <span className="k">Correction</span>
            <span className="v mono">/admin &lt;key&gt; forget · wipe · remember</span>
          </div>

          <div className="group-label">Behavior</div>
          <div className="kv">
            <span className="k">Autonomy</span>
            <span className="v">{autonomy}</span>
            <span className="k">Permissions</span>
            <span className="v">Read / Analyze granted · escalations gated</span>
            <span className="k">Voice</span>
            <span className="v">Planned</span>
          </div>

          <div className="group-label">Runtime</div>
          <div className="kv">
            <span className="k">App</span>
            <span className="v">Sable v{status?.system.version ?? "0.1.0"}</span>
            <span className="k">Platform</span>
            <span className="v">{native?.platform ?? "web"}</span>
            <span className="k">Electron</span>
            <span className="v">{native?.electron ?? "—"}</span>
            <span className="k">Node</span>
            <span className="v">{native?.node ?? "—"}</span>
          </div>
        </div>
      </div>
    </>
  );
}
