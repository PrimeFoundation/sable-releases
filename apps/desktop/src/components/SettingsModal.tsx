import { useState } from "react";
import type { ProviderId, SystemStatus } from "@sable/core";
import type { NativeInfo } from "../state/useSable";

interface Props {
  status: SystemStatus | null;
  native: NativeInfo | undefined;
  memories: string[];
  onProvider: (id: ProviderId) => void;
  onConfigure: (id: ProviderId, apiKey: string, model?: string) => void;
  onForget: (text: string) => void;
  onClear: () => void;
  onClose: () => void;
}

const PROVIDERS: { id: ProviderId; label: string; note: string }[] = [
  { id: "ollama", label: "Local · Ollama (recommended)", note: "Runs a private model on this machine via Ollama. No API key, no cost, fully offline." },
  { id: "mock", label: "Demo / Mock", note: "Deterministic offline responses. No network, no key." },
  { id: "anthropic", label: "Anthropic (Claude)", note: "Requires an API key. Calls api.anthropic.com." },
  { id: "openai", label: "OpenAI", note: "Requires an API key. Calls api.openai.com." },
  { id: "local", label: "Local (OpenAI-compatible)", note: "Any OpenAI-compatible endpoint (LM Studio, vLLM, …)." },
];

export function SettingsModal({
  status,
  native,
  memories,
  onProvider,
  onConfigure,
  onForget,
  onClear,
  onClose,
}: Props) {
  const current = (status?.model.provider ?? "mock") as ProviderId;
  const [provider, setProvider] = useState<ProviderId>(current);
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");

  const info = PROVIDERS.find((p) => p.id === provider)!;

  const apply = () => {
    onProvider(provider);
    if (provider !== "mock" && (apiKey || model)) {
      onConfigure(provider, apiKey, model || undefined);
    }
    onClose();
  };

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Settings</h2>
          <button className="close-x" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="modal-body">
          {status?.model.demo ? (
            <div className="demo-banner">
              <strong style={{ color: "var(--accent)" }}>Demo mode is active.</strong> Sable's
              intelligence is currently simulated. Selecting a real provider below routes messages to
              a live model through the exact same pipeline — no other part of Sable changes.
            </div>
          ) : (
            <div className="demo-banner" style={{ borderColor: "rgba(53,198,107,0.3)", background: "rgba(53,198,107,0.08)" }}>
              <strong style={{ color: "var(--ok)" }}>Live intelligence connected.</strong> Sable is
              running on <span className="mono">{status?.model.label}</span> ·{" "}
              <span className="mono">{status?.model.model}</span>. Responses are real.
            </div>
          )}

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

          {provider !== "mock" && (
            <>
              {(provider === "openai" || provider === "anthropic") && (
                <div className="field">
                  <label>API Key</label>
                  <input
                    type="password"
                    placeholder="Stored in memory only — never written to disk"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                  />
                  <span className="help">
                    Kept in memory for this session only. Not persisted, not logged.
                  </span>
                </div>
              )}
              <div className="field">
                <label>
                  {provider === "ollama" ? "Model" : provider === "local" ? "Endpoint / Model" : "Model (optional)"}
                </label>
                <input
                  placeholder={
                    provider === "ollama"
                      ? "qwen2.5:7b"
                      : provider === "local"
                        ? "model name"
                        : "leave blank for default"
                  }
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                />
                {provider === "ollama" && (
                  <span className="help">
                    Any model you've pulled with <span className="mono">ollama pull</span> (e.g.
                    qwen2.5:7b, llama3.1:8b, hermes3).
                  </span>
                )}
              </div>
            </>
          )}

          <div className="field">
            <label>Learned Memory · {memories.length} facts</label>
            <span className="help">
              What Sable has learned about you across conversations. It's a local model, so
              extraction can be imperfect — remove anything wrong.
            </span>
            <div className="mem-list">
              {memories.length === 0 ? (
                <div className="act-empty">Nothing learned yet.</div>
              ) : (
                memories.map((m) => (
                  <div className="mem-item" key={m}>
                    <span className="mem-text">{m}</span>
                    <button className="mem-forget" title="Forget this" onClick={() => onForget(m)}>
                      ×
                    </button>
                  </div>
                ))
              )}
            </div>
            {memories.length > 0 && (
              <button
                className="btn"
                style={{ alignSelf: "flex-start", marginTop: 8 }}
                onClick={onClear}
              >
                Forget everything
              </button>
            )}
          </div>

          <div className="field">
            <label>Runtime</label>
            <div className="kv-grid">
              <span className="k">App</span>
              <span className="v">Sable v{status?.system.version ?? "0.1.0"}</span>
              <span className="k">Platform</span>
              <span className="v">{native?.platform ?? "web"}</span>
              <span className="k">Electron</span>
              <span className="v">{native?.electron ?? "—"}</span>
              <span className="k">Chromium</span>
              <span className="v">{native?.chrome ?? "—"}</span>
              <span className="k">Node</span>
              <span className="v">{native?.node ?? "—"}</span>
            </div>
          </div>
        </div>

        <div className="modal-foot">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={apply}>
            Apply
          </button>
        </div>
      </div>
    </div>
  );
}
