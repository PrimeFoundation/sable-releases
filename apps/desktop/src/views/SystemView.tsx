import { useEffect, useState } from "react";
import type { IdentitySummary, MetricsSnapshot, ProviderId, SentinelStatus, SystemStatus } from "@sable/core";
import type { NativeInfo, SelfModEvent } from "../state/useSable";
import { KnowledgePanel } from "../components/KnowledgePanel";
import type { PiperStatus } from "../voice/piper";
import { DEFAULT_PROFILES, type Persona, type VoiceProfile } from "../voice/profiles";
import type { PerceptionConfig, EyesMode } from "@sable/core";
import type { EyesState } from "../voice/perception/EyesController";
import type { DeviceLists, DeviceSelection } from "../voice/perception/DeviceManager";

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
  memoriesCount: number;
  publicBio: string;
  onSaveBio: (text: string) => Promise<void>;
  onProvider: (id: ProviderId) => void;
  onConfigure: (id: ProviderId, apiKey: string, model?: string) => void;
  onVerifyOwner: (credential: string) => Promise<boolean>;
  onRecoverOwner: (recoveryCode: string, newCredential: string) => Promise<boolean>;
  onBackupIdentity: () => Promise<boolean>;
  onBackupAll: () => Promise<boolean>;
  onLock: () => void;
  selfModEnabled: boolean | null;
  onToggleSelfMod: (on: boolean) => Promise<void>;
  selfModLog: SelfModEvent[];
  sentinelStatus: SentinelStatus | null;
  sentinelAvailable: boolean;
  onToggleSentinel: (on: boolean) => void;
  autoRepairEnabled: boolean;
  onToggleAutoRepair: (on: boolean) => Promise<void>;
  knowledgeAvailable: boolean;
  knowledgeDocs: string[];
  onIngestDocument: (docId: string, text: string) => Promise<number>;
  onRemoveDocument: (docId: string) => Promise<void>;
  metrics: MetricsSnapshot | null;
  onExportData: () => Promise<void>;
  health: { subsystems: Record<string, { status: string; detail?: string }>; safeMode: boolean };
  onExportDiagnostics: () => Promise<void>;
  software: { app: string; schema: number; dataAheadOfApp: boolean; update?: Record<string, unknown> };
  onCheckUpdates: () => Promise<Record<string, unknown> | undefined>;
  voiceEngine: PiperStatus | null;
  voiceProfiles: Record<Persona, VoiceProfile>;
  onSetVoiceProfile: (persona: Persona, patch: Partial<VoiceProfile>) => void;
  onPreviewVoice: (p?: Persona) => void;
  voiceDiag: string;
  wakeWord: boolean;
  onSetWakeWord: (on: boolean) => void;
  perceptionConfig: PerceptionConfig;
  onSetPerceptionConfig: (patch: Partial<PerceptionConfig>) => void;
  flushedConversations: { id: string; title: string; updatedAt: number }[];
  onFlushChats: (scope: { olderThanDays?: number }) => void;
  onRestoreChat: (id: string) => void;
  onRestoreAllChats: () => void;
  eyesState: EyesState;
  onSetEyesMode: (mode: EyesMode) => void;
  deviceLists: DeviceLists;
  deviceSel: DeviceSelection;
  onSetDevice: (patch: Partial<DeviceSelection>) => void;
}

const EYES_MODES: { mode: EyesMode; label: string; hint: string }[] = [
  { mode: "off", label: "Off", hint: "Hard-off. Camera released, nothing seen or stored." },
  { mode: "on_demand", label: "On demand", hint: "Off until you ask a visual question." },
  { mode: "passive", label: "Passive", hint: "Low-rate presence + gesture awareness." },
  { mode: "conversation", label: "Conversation", hint: "Adaptive awareness while you talk." },
  { mode: "active", label: "Active", hint: "Full awareness for a visual task." },
];

/**
 * Chats & History — non-destructive cleanup. Flushing hides chat entries from the
 * Chats library to reduce clutter; it never deletes the questions asked, research,
 * memory, knowledge, or files gathered from them. Reversible via the restore area.
 */
function ChatsHistoryPanel({
  flushed,
  onFlush,
  onRestore,
  onRestoreAll,
}: {
  flushed: { id: string; title: string; updatedAt: number }[];
  onFlush: (scope: { olderThanDays?: number }) => void;
  onRestore: (id: string) => void;
  onRestoreAll: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <div className="group-label">Chats &amp; History</div>
      <p className="help" style={{ maxWidth: 560, marginBottom: 10 }}>
        Flushing clears old chats from your Chats library to reduce clutter. It is <b>not</b> deletion —
        Sable keeps everything she learned from them: research, facts, memory, files, and citations all remain.
      </p>
      {!confirming ? (
        <button className="btn" onClick={() => setConfirming(true)}>Flush chats…</button>
      ) : (
        <div className="confirm-card" style={{ maxWidth: 560 }}>
          <p style={{ margin: "0 0 4px", color: "var(--text)", fontSize: 13, fontWeight: 550 }}>Flush chats from the library?</p>
          <ul className="help" style={{ margin: "0 0 12px", paddingLeft: 18, lineHeight: 1.6 }}>
            <li>Chat entries are removed from the Chats screen.</li>
            <li>Sable’s retained knowledge, research, facts, and files stay preserved.</li>
            <li>This does not erase anything Sable learned — and it’s reversible below.</li>
          </ul>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="btn" onClick={() => { onFlush({}); setConfirming(false); }}>Flush all visible chats</button>
            <button className="btn" onClick={() => { onFlush({ olderThanDays: 30 }); setConfirming(false); }}>Flush older than 30 days</button>
            <button className="btn ghost" onClick={() => setConfirming(false)}>Cancel</button>
          </div>
        </div>
      )}

      {flushed.length > 0 && (
        <div style={{ maxWidth: 560, marginTop: 16 }}>
          <div className="switch-title" style={{ display: "flex", alignItems: "center" }}>
            Flushed chats ({flushed.length})
            <button className="btn ghost" style={{ marginLeft: "auto", fontSize: 12 }} onClick={onRestoreAll}>Restore all</button>
          </div>
          <div className="chat-list" style={{ marginTop: 8 }}>
            {flushed.slice(0, 20).map((c) => (
              <div className="chat-row" key={c.id} style={{ cursor: "default" }}>
                <div className="chat-row-main">
                  <span className="chat-row-title">{c.title || "Untitled chat"}</span>
                </div>
                <button className="btn ghost" style={{ fontSize: 12 }} onClick={() => onRestore(c.id)}>Restore</button>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

/**
 * Eyes & devices. The camera is opt-in and privacy-first: "off" is a true hard-off,
 * "active" shows a clear indicator, and Sable never identifies people, infers
 * emotion, or records. Device selectors pick the mic, camera, and audio output.
 */
function EyesDevicesPanel({
  eyes,
  onSetMode,
  lists,
  sel,
  onSetDevice,
}: {
  eyes: EyesState;
  onSetMode: (m: EyesMode) => void;
  lists: DeviceLists;
  sel: DeviceSelection;
  onSetDevice: (patch: Partial<DeviceSelection>) => void;
}) {
  const picker = (
    label: string,
    devices: MediaDeviceInfo[],
    value: string,
    onPick: (id: string) => void,
    fallback: string,
  ) => (
    <label style={{ display: "block", marginTop: 10 }}>
      <div className="switch-title" style={{ marginBottom: 4 }}>{label}</div>
      <select
        value={value}
        onChange={(e) => onPick(e.target.value)}
        style={{ width: "100%", maxWidth: 360, padding: "7px 9px", borderRadius: "var(--r)", background: "var(--panel-2)", border: "1px solid var(--line-2)", color: "var(--text)" }}
      >
        <option value="">{fallback}</option>
        {devices.map((d) => (
          <option key={d.deviceId} value={d.deviceId}>{d.label || `${label} ${d.deviceId.slice(0, 6)}`}</option>
        ))}
      </select>
    </label>
  );
  return (
    <>
      <div className="group-label">Eyes &amp; Devices</div>
      <div className="kv" style={{ maxWidth: 560 }}>
        <span className="k">Camera</span>
        <span className="v">
          <span className={`dot ${eyes.cameraActive ? "err" : "idle"}`} />{" "}
          {eyes.cameraActive ? `ON — ${eyes.mode}${eyes.detail ? ` · ${eyes.detail}` : ""}` : "Sable's eyes are off"}
        </span>
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", maxWidth: 560, marginTop: 10 }}>
        {EYES_MODES.map((m) => (
          <button
            key={m.mode}
            className={`btn${eyes.mode === m.mode ? " primary" : ""}`}
            title={m.hint}
            onClick={() => onSetMode(m.mode)}
          >
            {m.label}
          </button>
        ))}
      </div>
      <p className="help" style={{ maxWidth: 560, marginTop: 6 }}>
        {EYES_MODES.find((m) => m.mode === eyes.mode)?.hint} Local only — no recording, no face recognition,
        no emotion or identity inference.
      </p>

      <div style={{ maxWidth: 560, marginTop: 8 }}>
        {picker("Microphone", lists.mics, sel.micId, (id) => onSetDevice({ micId: id }), "System default")}
        {picker("Camera", lists.cameras, sel.cameraId, (id) => onSetDevice({ cameraId: id }), "System default")}
        {picker("Audio output", lists.outputs, sel.outputId, (id) => onSetDevice({ outputId: id }), "System default")}
        <label className="init-check" style={{ marginTop: 12 }}>
          <input type="checkbox" checked={sel.autoSwitchOutput} onChange={(e) => onSetDevice({ autoSwitchOutput: e.target.checked })} />
          <span><b>Auto-switch output</b> — when a headset is unplugged, move to external speakers. Off by default.</span>
        </label>
      </div>
    </>
  );
}

/**
 * Perception — how socially reactive Sable's hearing is. She always hears you; this
 * tunes what she reacts to (a sneeze → "Bless you"), how readily she yields the turn,
 * and what she stays quiet about. Her own audio and background noise are ignored by
 * construction; these are the human-facing dials on top of that.
 */
function PerceptionPanel({
  cfg,
  onSet,
}: {
  cfg: PerceptionConfig;
  onSet: (patch: Partial<PerceptionConfig>) => void;
}) {
  const seg = <K extends keyof PerceptionConfig>(key: K, opts: PerceptionConfig[K][]) => (
    <div style={{ display: "flex", gap: 6 }}>
      {opts.map((o) => (
        <button
          key={String(o)}
          className={`btn${cfg[key] === o ? " primary" : ""}`}
          style={{ flex: 1, textTransform: "capitalize" }}
          onClick={() => onSet({ [key]: o } as Partial<PerceptionConfig>)}
        >
          {String(o)}
        </button>
      ))}
    </div>
  );
  return (
    <>
      <div className="group-label">Perception</div>
      <p className="help" style={{ maxWidth: 560, marginBottom: 10 }}>
        Sable listens to converse, not to surveil. She ignores her own voice and background noise;
        these dials set how she reacts to <i>you</i>.
      </p>
      <div style={{ maxWidth: 560 }}>
        <div className="switch-title" style={{ margin: "10px 0 4px" }}>Reactivity</div>
        <p className="help" style={{ margin: "0 0 6px" }}>How readily she offers small conversational asides.</p>
        {seg("reactivity", ["quiet", "natural", "expressive"])}

        <div className="switch-title" style={{ margin: "14px 0 4px" }}>Care</div>
        <p className="help" style={{ margin: "0 0 6px" }}>Warmth of a wellbeing check-in when something sounds rough.</p>
        {seg("care", ["reserved", "warm", "attentive"])}

        <label className="init-check" style={{ marginTop: 16 }}>
          <input type="checkbox" checked={cfg.eventReactions.sneeze !== false} onChange={(e) => onSet({ eventReactions: { ...cfg.eventReactions, sneeze: e.target.checked } })} />
          <span><b>Acknowledge sneezes</b> — a light “Bless you” after her current sentence.</span>
        </label>
        <label className="init-check" style={{ marginTop: 8 }}>
          <input type="checkbox" checked={cfg.wellbeingCheckins} onChange={(e) => onSet({ wellbeingCheckins: e.target.checked })} />
          <span><b>Wellbeing check-ins</b> — one gentle, non-alarmist “You okay?” after repeated coughing.</span>
        </label>
      </div>
    </>
  );
}

/** One labelled slider that commits + auditions on release. */
function Knob({
  label,
  hint,
  value,
  min,
  max,
  step,
  fmt,
  onCommit,
}: {
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  step: number;
  fmt: (n: number) => string;
  onCommit: (n: number) => void;
}) {
  const [draft, setDraft] = useState(value);
  // Keep the slider in step when the profile changes underneath (persona switch/reset).
  useEffect(() => setDraft(value), [value]);
  return (
    <div style={{ marginTop: 12 }}>
      <div className="switch-title" style={{ marginBottom: 2, display: "flex", justifyContent: "space-between" }}>
        <span>{label}</span>
        <span className="mono" style={{ fontWeight: 400, color: "var(--text-dim)" }}>{fmt(draft)}</span>
      </div>
      <p className="help" style={{ margin: "0 0 6px" }}>{hint}</p>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={draft}
        onChange={(e) => setDraft(Number(e.target.value))}
        onMouseUp={(e) => onCommit(Number((e.target as HTMLInputElement).value))}
        onKeyUp={(e) => onCommit(Number((e.target as HTMLInputElement).value))}
        style={{ width: "100%", accentColor: "var(--crimson)" }}
      />
    </div>
  );
}

/**
 * Voice — local neural, Supertonic 3 primary with Kokoro-82M fallback. Two minds,
 * two voices: pick the persona, choose its engine voice and pace, and audition.
 * Only the owner can judge "perfect," so every change auditions.
 */
function VoicePanel({
  engine,
  profiles,
  onSetProfile,
  onPreview,
  diag,
  wakeWord,
  onSetWakeWord,
}: {
  engine: PiperStatus | null;
  profiles: Record<Persona, VoiceProfile>;
  onSetProfile: (persona: Persona, patch: Partial<VoiceProfile>) => void;
  onPreview: (p?: Persona) => void;
  diag: string;
  wakeWord: boolean;
  onSetWakeWord: (on: boolean) => void;
}) {
  const active = engine?.available === true;
  const engines = engine?.health?.engines ?? [];
  const supertonic = engines.find((e) => e.id === "supertonic");
  // The voices the owner can pick from: prefer Supertonic's, else whatever is ready.
  const voiceList = (supertonic?.ready ? supertonic.voices : engines.find((e) => e.ready)?.voices) ?? [];
  const [persona, setPersona] = useState<Persona>("sable");
  const [testing, setTesting] = useState(false);
  const [testOut, setTestOut] = useState<string>("");
  const prof = profiles[persona];
  const set = (patch: Partial<VoiceProfile>) => {
    onSetProfile(persona, patch);
    onPreview(persona);
  };

  const runVoiceTest = async () => {
    const tts = window.sableNative?.tts;
    if (!tts?.voiceTest) return;
    setTesting(true);
    setTestOut("Rendering the same line through Supertonic F1/F2/F3 and Kokoro af_heart…");
    try {
      const res = await tts.voiceTest("Hello. I'm Sable, and this is how I sound.");
      setTestOut(res.map((r) => `${r.ok ? "✓" : "✗"} ${r.engine}/${r.voice} ${r.ok ? `${r.ms}ms` : (r.error ?? "failed")}`).join("   "));
    } catch (e) {
      setTestOut(`Voice test failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setTesting(false);
    }
  };

  return (
    <>
      <div className="group-label">Voice</div>
      {/* Per-engine health — Supertonic primary, Kokoro fallback. */}
      <div className="kv" style={{ maxWidth: 560 }}>
        <span className="k">Engine</span>
        <span className="v">
          <span className={`dot ${active ? "ok" : "idle"}`} />{" "}
          {active ? `Local neural · active: ${engine?.health?.active ?? engine?.engine}` : "Browser voice (fallback)"}
        </span>
      </div>
      {engines.length > 0 && (
        <div className="help mono" style={{ maxWidth: 560, marginTop: 4 }}>
          {engines.map((e) => `${e.ready ? "●" : "○"} ${e.id}${e.id === engine?.health?.primary ? " (primary)" : ""}`).join("   ")}
        </div>
      )}

      {active && (
        <div style={{ maxWidth: 560, marginTop: 14 }}>
          {/* Persona selector — Sable and Aeon are two different minds, two voices. */}
          <div style={{ display: "flex", gap: 6, marginBottom: 4 }}>
            {(["sable", "aeon"] as Persona[]).map((p) => (
              <button
                key={p}
                className={`btn${persona === p ? " primary" : ""}`}
                style={{ flex: 1, textTransform: "capitalize" }}
                onClick={() => setPersona(p)}
              >
                {p}
              </button>
            ))}
          </div>
          <p className="help" style={{ margin: "0 0 8px" }}>
            {persona === "sable"
              ? "Sable's voice — present and warm. This is the voice she speaks every reply in."
              : "Aeon's voice — calmer and more measured. Used when Sable's brother speaks (e.g. reading his findings aloud)."}
          </p>

          {/* Voice picker — the neural engine's female/male preset voices. */}
          <div className="switch-title" style={{ marginBottom: 6 }}>Voice</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 4 }}>
            {voiceList.map((v) => (
              <button
                key={v}
                className={`btn${prof.voice === v ? " primary" : ""}`}
                style={{ minWidth: 52 }}
                onClick={() => set({ voice: v })}
              >
                {v}
              </button>
            ))}
          </div>

          <Knob
            label="Pace"
            hint="Speaking rate. Lower is slower and more deliberate; higher is quicker."
            value={prof.speed}
            min={0.5}
            max={1.5}
            step={0.02}
            fmt={(n) => `${n.toFixed(2)}×`}
            onCommit={(n) => set({ speed: n })}
          />

          <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
            <button className="btn primary" onClick={() => onPreview(persona)}>▶ Test {persona === "aeon" ? "Aeon" : "Sable"}</button>
            <button className="btn" onClick={() => onSetProfile(persona, DEFAULT_PROFILES[persona])}>Reset to default</button>
            <button className="btn" disabled={testing} onClick={runVoiceTest}>Audition all voices</button>
          </div>

          {diag && (
            <div className="help mono" style={{ marginTop: 10, color: diag.startsWith("✓") ? "var(--text)" : "var(--crimson-bright)" }}>
              {diag}
            </div>
          )}
          {testOut && (
            <div className="help mono" style={{ marginTop: 8 }}>{testOut}</div>
          )}
        </div>
      )}

      <label className="init-check" style={{ marginTop: 14, marginBottom: 0 }}>
        <input type="checkbox" checked={wakeWord} onChange={(e) => onSetWakeWord(e.target.checked)} />
        <span>
          <b>Wake word</b> — only respond when addressed as “Sable …” (ignore other speech). Off = respond to everything.
        </span>
      </label>

      {!active && (
        <p className="help" style={{ maxWidth: 560, marginTop: 10 }}>
          The neural voice engines aren't loaded yet — Sable is using the built-in OS voice.
          {engine?.detail ? ` (${engine.detail})` : ""} Supertonic 3 + Kokoro-82M load at startup from the
          local <span className="mono">models</span> folder; everything stays on-device.
        </p>
      )}
    </>
  );
}

function fmtDate(t: number): string {
  return new Date(t).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}

function fmtTime(t: number): string {
  return t ? new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "";
}

/** One-line human summary of a self-modification / deploy audit event. */
function summarizeSelfMod(e: SelfModEvent): { label: string; tone: "info" | "good" | "warn" } {
  const p = e.payload;
  const s = (k: string) => (typeof p[k] === "string" ? (p[k] as string) : undefined);
  switch (e.type) {
    case "SELF_MOD_PROPOSED":
      return { label: `Proposed: ${s("summary") ?? "change"}`, tone: "info" };
    case "SELF_MOD_APPLIED":
      return { label: `Applied on ${s("branch") ?? "branch"} (${s("commit") ?? "?"}) — validated, not yet deployed`, tone: "good" };
    case "SELF_MOD_REVERTED":
      return { label: `Reverted — validation failed at ${s("failedCheck") ?? "a check"}`, tone: "warn" };
    case "SELF_MOD_REJECTED":
      return { label: "Rejected — owner did not approve", tone: "warn" };
    case "DEPLOY_APPLIED":
      return { label: `Deployed ${s("branch") ?? ""} → ${s("commit") ?? ""}`, tone: "good" };
    case "DEPLOY_ROLLED_BACK":
      return { label: `Deploy rolled back — ${s("failedCheck") ?? "check"} failed`, tone: "warn" };
    case "DEPLOY_REJECTED":
      return { label: "Deploy rejected — owner did not approve", tone: "warn" };
    case "SELF_MOD_ENABLED_CHANGED":
      return { label: `Self-modification ${p.enabled ? "enabled" : "disabled"}`, tone: "info" };
    default:
      return { label: e.type, tone: "info" };
  }
}

export function SystemView({
  status,
  native,
  autonomy,
  identity,
  memoriesCount,
  publicBio,
  onSaveBio,
  onProvider,
  onConfigure,
  onVerifyOwner,
  onRecoverOwner,
  onBackupIdentity,
  onBackupAll,
  onLock,
  selfModEnabled,
  onToggleSelfMod,
  selfModLog,
  sentinelStatus,
  sentinelAvailable,
  onToggleSentinel,
  autoRepairEnabled,
  onToggleAutoRepair,
  knowledgeAvailable,
  knowledgeDocs,
  onIngestDocument,
  onRemoveDocument,
  metrics,
  onExportData,
  health,
  onExportDiagnostics,
  software,
  onCheckUpdates,
  voiceEngine,
  voiceProfiles,
  onSetVoiceProfile,
  onPreviewVoice,
  voiceDiag,
  wakeWord,
  onSetWakeWord,
  perceptionConfig,
  onSetPerceptionConfig,
  flushedConversations,
  onFlushChats,
  onRestoreChat,
  onRestoreAllChats,
  eyesState,
  onSetEyesMode,
  deviceLists,
  deviceSel,
  onSetDevice,
}: Props) {
  const current = (status?.model.provider ?? "mock") as ProviderId;
  const [provider, setProvider] = useState<ProviderId>(current);
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [saved, setSaved] = useState(false);
  const info = PROVIDERS.find((p) => p.id === provider)!;

  const [cred, setCred] = useState("");
  const [authMsg, setAuthMsg] = useState("");
  const [backupMsg, setBackupMsg] = useState("");
  const verified = identity?.ownerVerified ?? false;
  const backup = async () => {
    const ok = await onBackupIdentity();
    setBackupMsg(ok ? "Identity backup saved. Keep it somewhere safe — it restores ownership after a wipe or on a new machine." : "No identity to back up yet.");
    setTimeout(() => setBackupMsg(""), 6000);
  };
  const backupFull = async () => {
    const ok = await onBackupAll();
    setBackupMsg(ok ? "Full backup saved — identity, conversations, research, and settings. This transplants Sable to a new machine." : "Nothing to back up yet.");
    setTimeout(() => setBackupMsg(""), 6000);
  };
  const updateEnabled = software.update?.enabled === true;
  const updateState = String(software.update?.state ?? (updateEnabled ? "idle" : "disabled"));
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateMsg, setUpdateMsg] = useState("");
  const checkUpdates = async () => {
    setUpdateChecking(true);
    setUpdateMsg("");
    try {
      const s = await onCheckUpdates();
      const state = String(s?.state ?? "disabled");
      if (state === "available") setUpdateMsg(`Update available: ${String(s?.availableVersion ?? "")}. Review and apply is owner-approved (not automatic).`);
      else if (state === "up-to-date") setUpdateMsg("You're on the latest version.");
      else if (state === "disabled") setUpdateMsg("Updates are turned off. They stay off until you enable them and a signed release feed is configured.");
      else if (state === "error") setUpdateMsg(`Update check failed: ${String(s?.lastError ?? "unknown error")}.`);
    } finally {
      setUpdateChecking(false);
    }
  };
  const [bioDraft, setBioDraft] = useState(publicBio);
  const [bioSaved, setBioSaved] = useState(false);
  const saveBio = async () => {
    await onSaveBio(bioDraft);
    setBioSaved(true);
    setTimeout(() => setBioSaved(false), 1800);
  };
  const unlock = async () => {
    setAuthMsg("");
    const ok = await onVerifyOwner(cred);
    setCred("");
    setAuthMsg(ok ? "" : "Credential rejected.");
  };

  const [showRecover, setShowRecover] = useState(false);
  const [recCode, setRecCode] = useState("");
  const [recNew, setRecNew] = useState("");
  const [recNew2, setRecNew2] = useState("");
  const [recMsg, setRecMsg] = useState("");
  const recover = async () => {
    setRecMsg("");
    if (recNew.length < 8) return setRecMsg("New credential must be at least 8 characters.");
    if (recNew !== recNew2) return setRecMsg("New credentials do not match.");
    const ok = await onRecoverOwner(recCode, recNew);
    if (ok) {
      setRecCode("");
      setRecNew("");
      setRecNew2("");
      setShowRecover(false);
      setRecMsg("");
    } else {
      setRecMsg("Recovery code not accepted. Check it matches the code shown at setup.");
    }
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
        <span className="title">System &amp; Settings</span>
      </header>
      <div className="work-body">
        <div className="page">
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

            {!verified && (
              <div style={{ marginTop: 10 }}>
                {!showRecover ? (
                  <button className="linklike" onClick={() => setShowRecover(true)}>
                    Credential rejected? Use your recovery code →
                  </button>
                ) : (
                  <div className="recover-box">
                    <div className="switch-title" style={{ marginBottom: 8 }}>Recover owner access</div>
                    <p className="help" style={{ marginBottom: 10 }}>
                      Enter the one-time recovery code shown when you first set up Sable, then choose a new
                      credential. This proves ownership without your old credential and resets it.
                    </p>
                    <input
                      className="recover-input mono"
                      placeholder="Recovery code (e.g. ABCDE-FGHJK-…)"
                      value={recCode}
                      onChange={(e) => setRecCode(e.target.value)}
                    />
                    <input
                      className="recover-input"
                      type="password"
                      placeholder="New owner credential (min 8 characters)"
                      value={recNew}
                      onChange={(e) => setRecNew(e.target.value)}
                    />
                    <input
                      className="recover-input"
                      type="password"
                      placeholder="Confirm new credential"
                      value={recNew2}
                      onChange={(e) => setRecNew2(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && recover()}
                    />
                    {recMsg && <div className="init-error" style={{ marginTop: 4 }}>{recMsg}</div>}
                    <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                      <button className="btn primary" onClick={recover}>Reset credential</button>
                      <button className="btn" onClick={() => { setShowRecover(false); setRecMsg(""); }}>Cancel</button>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--line-2)" }}>
              <div className="switch-title" style={{ marginBottom: 6 }}>Ownership backup</div>
              <p className="help" style={{ marginBottom: 10 }}>
                Save an encrypted identity backup. It carries no plaintext secret — restoring it on a
                fresh install (or a new machine) re-seats you as owner, then you confirm with your
                credential. This is your insurance that ownership can never be permanently lost.
              </p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button className="btn" onClick={backup}>Back up identity to file</button>
                <button className="btn" onClick={backupFull}>Full backup (identity + memory)</button>
              </div>
              <p className="help" style={{ marginTop: 8 }}>
                The full backup also carries your conversations, Aeon's accumulated research, preferences,
                and voice — everything needed to transplant Sable to a new machine. Restore it from the
                initialization screen on a fresh install.
              </p>
              {backupMsg && <div className="help" style={{ marginTop: 8, color: "var(--text)" }}>{backupMsg}</div>}
            </div>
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
          <p className="help" style={{ maxWidth: 520, marginBottom: 14 }}>
            Sable saves what it learns quietly as you talk — {memoriesCount} private{" "}
            {memoriesCount === 1 ? "memory" : "memories"} on this profile, held locally and never
            shared. Correct it any time with an owner command in chat:{" "}
            <span className="mono">/admin forget &lt;text&gt;</span> ·{" "}
            <span className="mono">wipe memory</span>.
          </p>

          <div className="field">
            <label>Public statement</label>
            <textarea
              rows={3}
              value={bioDraft}
              onChange={(e) => setBioDraft(e.target.value)}
              disabled={!verified}
              style={{
                padding: "11px 13px",
                borderRadius: "var(--r)",
                background: "var(--panel-2)",
                border: "1px solid var(--line-2)",
                fontSize: "13.5px",
                outline: "none",
                resize: "vertical",
                fontFamily: "inherit",
                color: verified ? "var(--text)" : "var(--text-mute)",
              }}
            />
            <span className="help">
              The <b>only</b> thing Sable will share about you — its answer when anyone asks who you
              are. Everything else stays private. {verified ? "" : "Unlock owner to edit."}
            </span>
            {verified && (
              <button className="btn primary" style={{ marginTop: 4 }} onClick={saveBio}>
                {bioSaved ? "Saved ✓" : "Save statement"}
              </button>
            )}
          </div>

          <KnowledgePanel
            available={knowledgeAvailable}
            docs={knowledgeDocs}
            onIngest={onIngestDocument}
            onRemove={onRemoveDocument}
          />

          <div className="group-label">Diagnostics</div>
          {health.safeMode && (
            <div className="init-error" style={{ maxWidth: 560, marginBottom: 10 }}>
              ⚠ Safe mode — Sable started minimally after repeated failed launches. Background research and
              self-monitoring are paused. Restart normally once things look healthy.
            </div>
          )}
          <div className="health-grid">
            {Object.entries(health.subsystems).map(([name, s]) => (
              <div key={name} className="health-row">
                <span className={`dot ${s.status === "unavailable" || s.status === "degraded" ? "warn" : "ok"}`} />
                <span className="health-name">{name}</span>
                <span className="health-status mono">{s.status}</span>
                {s.detail && <span className="health-detail">{s.detail}</span>}
              </div>
            ))}
          </div>
          <button className="btn" style={{ marginTop: 10 }} onClick={() => void onExportDiagnostics()}>
            Export diagnostics (JSON)
          </button>

          <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid var(--line-2)" }}>
            <div className="switch-title" style={{ marginBottom: 6 }}>Software &amp; updates</div>
            <div className="health-grid" style={{ marginBottom: 8 }}>
              <div className="health-row">
                <span className="dot ok" /><span className="health-name">App version</span>
                <span className="health-status mono">{software.app || "—"}</span>
              </div>
              <div className="health-row">
                <span className="dot ok" /><span className="health-name">Data schema</span>
                <span className="health-status mono">v{software.schema}</span>
                {software.dataAheadOfApp && <span className="health-detail">data written by a newer app</span>}
              </div>
              <div className="health-row">
                <span className={`dot ${updateState === "available" ? "warn" : "ok"}`} />
                <span className="health-name">Updates</span>
                <span className="health-status mono">{updateState}</span>
                {updateEnabled ? null : <span className="health-detail">off — manual, owner-approved only</span>}
              </div>
            </div>
            <button className="btn" onClick={checkUpdates} disabled={updateChecking}>
              {updateChecking ? "Checking…" : "Check for updates"}
            </button>
            {updateMsg && <div className="help" style={{ marginTop: 8 }}>{updateMsg}</div>}
            <p className="help" style={{ marginTop: 8 }}>
              Updates are disabled by default. When enabled, Sable only ever applies signed releases you
              approve — your data (identity, memory, research, backups) is never touched by an update.
            </p>
          </div>

          <VoicePanel
            engine={voiceEngine}
            profiles={voiceProfiles}
            onSetProfile={onSetVoiceProfile}
            onPreview={onPreviewVoice}
            diag={voiceDiag}
            wakeWord={wakeWord}
            onSetWakeWord={onSetWakeWord}
          />

          <PerceptionPanel cfg={perceptionConfig} onSet={onSetPerceptionConfig} />

          <EyesDevicesPanel
            eyes={eyesState}
            onSetMode={onSetEyesMode}
            lists={deviceLists}
            sel={deviceSel}
            onSetDevice={onSetDevice}
          />

          <ChatsHistoryPanel
            flushed={flushedConversations}
            onFlush={onFlushChats}
            onRestore={onRestoreChat}
            onRestoreAll={onRestoreAllChats}
          />

          <div className="group-label">Your Data</div>
          <p className="help" style={{ maxWidth: 520, marginBottom: 10 }}>
            Everything Sable knows lives on this machine and is yours. Export a complete, portable copy —
            conversations and learned memory — as JSON any time. (Secrets and your owner key are never included.)
          </p>
          <button className="btn" onClick={() => void onExportData()}>
            Export all my data (JSON)
          </button>

          <div className="group-label">Behavior</div>
          <div className="kv">
            <span className="k">Autonomy</span>
            <span className="v">{autonomy}</span>
            <span className="k">Permissions</span>
            <span className="v">Read / Analyze granted · escalations gated</span>
            <span className="k">Voice</span>
            <span className="v">Planned</span>
          </div>

          <div className="group-label">Self-Engineering · the Forge</div>
          {selfModEnabled === null ? (
            <div className="kv">
              <span className="k">Self-modification</span>
              <span className="v">
                <span className="dot idle" /> Unavailable (desktop only)
              </span>
            </div>
          ) : (
            <div style={{ maxWidth: 560 }}>
              <div className="switch-row">
                <label className={`switch${verified ? "" : " disabled"}`}>
                  <input
                    type="checkbox"
                    checked={selfModEnabled}
                    disabled={!verified}
                    onChange={(e) => void onToggleSelfMod(e.target.checked)}
                  />
                  <span className="switch-track">
                    <span className="switch-thumb" />
                  </span>
                </label>
                <div className="switch-text">
                  <div className="switch-title">
                    Self-modification — <b>{selfModEnabled ? "On" : "Off"}</b>
                  </div>
                  <div className="switch-sub">
                    {verified
                      ? "Sable may change its own code."
                      : "Unlock the owner session (Sable Identity, above) to change this."}
                  </div>
                </div>
              </div>
              <p className="help" style={{ marginTop: 12 }}>
                When on, Sable can change its own <b>open-tier</b> code autonomously — every change is validated on
                an isolated branch and kept only if it passes, and is fully reversible. Changes touching the
                <b> Constitution</b> (permissions, identity, privacy, network) always stop for your approval.
                Your choice here persists across restarts.
              </p>
            </div>
          )}

          {sentinelAvailable && (
            <div style={{ marginTop: 18, maxWidth: 560 }}>
              <div className="switch-row">
                <label className="switch">
                  <input
                    type="checkbox"
                    checked={sentinelStatus?.running ?? false}
                    onChange={(e) => onToggleSentinel(e.target.checked)}
                  />
                  <span className="switch-track">
                    <span className="switch-thumb" />
                  </span>
                </label>
                <div className="switch-text">
                  <div className="switch-title">
                    Continuous self-monitoring (Sentinel) — <b>{sentinelStatus?.running ? "On" : "Off"}</b>
                    {sentinelStatus?.checking && <span className="sentinel-live"> · checking {sentinelStatus.checking}…</span>}
                  </div>
                  <div className="switch-sub">
                    {!sentinelStatus?.running
                      ? "Off — Sable is not watching itself right now."
                      : sentinelStatus.mode === "idle"
                        ? "Idle — everything verified green; resting until the code changes (saves CPU)."
                        : "Active — the code changed; sweeping to re-verify every dimension."}
                  </div>
                </div>
              </div>

              {sentinelStatus && sentinelStatus.snapshots.length > 0 && (
                <div className="sentinel-grid">
                  {sentinelStatus.snapshots.map((s) => (
                    <div className="sentinel-cell" key={s.check}>
                      <span className={`dot ${s.ok ? "ok" : "err"}`} />
                      <span className="mono">{s.check}</span>
                      <span className="sentinel-cell-t">{s.ok ? "passing" : "FAILING"}</span>
                    </div>
                  ))}
                  <div className="sentinel-cell">
                    <span className="mono" style={{ color: "var(--text-mute)" }}>{sentinelStatus.cycles} checks run</span>
                  </div>
                </div>
              )}
              {sentinelStatus && sentinelStatus.issues.length > 0 && (
                <p className="help" style={{ marginTop: 8, color: "var(--warn)" }}>
                  {sentinelStatus.issues.length} detected issue{sentinelStatus.issues.length === 1 ? "" : "s"} — latest:{" "}
                  <span className="mono">{sentinelStatus.issues[0].check}</span>.
                </p>
              )}

              <div className="switch-row" style={{ marginTop: 16 }}>
                <label className={`switch${verified && selfModEnabled ? "" : " disabled"}`}>
                  <input
                    type="checkbox"
                    checked={autoRepairEnabled}
                    disabled={!verified || !selfModEnabled}
                    onChange={(e) => void onToggleAutoRepair(e.target.checked)}
                  />
                  <span className="switch-track">
                    <span className="switch-thumb" />
                  </span>
                </label>
                <div className="switch-text">
                  <div className="switch-title">
                    Full-auto self-repair — <b>{autoRepairEnabled ? "On" : "Off"}</b>
                  </div>
                  <div className="switch-sub">
                    {!selfModEnabled
                      ? "Requires self-modification (above) to be on."
                      : !verified
                        ? "Unlock the owner session to change this."
                        : "On a detected regression, Sable fixes it and ships it — no approval. Every fix must survive typecheck + the suite run twice + build on an isolated branch, then re-validate on deploy, or it's discarded."}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div style={{ marginTop: 14 }}>
            <div className="group-label" style={{ marginTop: 0 }}>Audit trail</div>
            {selfModLog.length === 0 ? (
              <p className="help">No self-modification activity yet. Everything Sable does to itself will appear here.</p>
            ) : (
              <div className="audit">
                {[...selfModLog].reverse().map((e, i) => {
                  const { label, tone } = summarizeSelfMod(e);
                  return (
                    <div className="audit-row" key={`${e.at}-${i}`}>
                      <span className={`dot ${tone === "good" ? "ok" : tone === "warn" ? "err" : "idle"}`} />
                      <span className="audit-label">{label}</span>
                      <span className="audit-time mono">{fmtTime(e.at)}</span>
                    </div>
                  );
                })}
              </div>
            )}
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

          {metrics && (
            <>
              <div className="group-label">Metrics (this session)</div>
              <div className="kv">
                <span className="k">Turns</span>
                <span className="v">{metrics.turns}</span>
                <span className="k">Avg response</span>
                <span className="v">{metrics.avgLatencyMs ? `${metrics.avgLatencyMs} ms` : "—"}</span>
                <span className="k">Tool calls</span>
                <span className="v">
                  {metrics.toolCalls} · {Math.round(metrics.toolSuccessRate * 100)}% ok
                </span>
                <span className="k">Facts learned</span>
                <span className="v">{metrics.factsLearned}</span>
                <span className="k">Self-changes</span>
                <span className="v">{metrics.selfChanges}</span>
                <span className="k">Errors</span>
                <span className="v">
                  <span className={`dot ${metrics.errors ? "err" : "ok"}`} /> {metrics.errors}
                </span>
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
