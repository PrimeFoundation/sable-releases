import { useState } from "react";
import type { InitializeInput } from "@sable/core";
import { SableMark } from "../components/icons";

interface Props {
  onComplete: (input: InitializeInput) => Promise<string>;
  onRestore: (raw: unknown) => Promise<boolean>;
  onEnter: () => void;
}

export function InitializationView({ onComplete, onRestore, onEnter }: Props) {
  const [step, setStep] = useState<"form" | "recovery" | "restore">("form");
  const [displayName, setName] = useState("");
  const [handle, setHandle] = useState("");
  const [credential, setCred] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [recoveryCode, setRecovery] = useState("");
  const [ack, setAck] = useState(false);
  const [restoredName, setRestoredName] = useState("");

  const restoreFromFile = async (file: File) => {
    setError("");
    setBusy(true);
    try {
      const raw = JSON.parse(await file.text());
      const ok = await onRestore(raw);
      if (!ok) {
        setError("That file isn't a valid Sable identity backup, or an owner already exists on this device.");
        return;
      }
      setRestoredName(raw?.owner?.displayName ?? raw?.data?.["identity:state"]?.owner?.displayName ?? "your identity");
    } catch {
      setError("Couldn't read that file. Choose the sable-identity-backup-*.json or sable-full-backup-*.json you saved.");
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    setError("");
    if (!displayName.trim()) return setError("Enter a creator display name.");
    if (credential.length < 8) return setError("Owner credential must be at least 8 characters.");
    if (credential !== confirm) return setError("Credentials do not match.");
    setBusy(true);
    try {
      const code = await onComplete({ displayName: displayName.trim(), handle: handle.trim() || undefined, credential });
      setRecovery(code);
      setStep("recovery");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Initialization failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="init">
      <div className="init-card">
        <div className="init-head">
          <span style={{ color: "var(--crimson)" }}>
            <SableMark size={40} />
          </span>
          <div>
            <div className="init-title">SABLE</div>
            <div className="eyebrow">System Initialization</div>
          </div>
        </div>

        {step === "form" ? (
          <>
            <p className="init-lead">
              Sable has not yet established its primary owner. This one-time ceremony creates your
              Creator identity and a cryptographic owner key held on this device. It is not tied to
              any developer, account, or AI assistant.
            </p>

            <div className="field">
              <label>Creator Display Name</label>
              <input value={displayName} onChange={(e) => setName(e.target.value)} placeholder="e.g. Marcus" autoFocus />
              <span className="help">A display identity — your legal name is not required.</span>
            </div>
            <div className="field">
              <label>Handle (optional)</label>
              <input value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="@handle" />
            </div>
            <div className="field">
              <label>Owner Credential</label>
              <input
                type="password"
                value={credential}
                onChange={(e) => setCred(e.target.value)}
                placeholder="At least 8 characters"
              />
              <span className="help">
                Protects your owner key. Never stored in plaintext, source, Git, or logs — only a
                key derived from it can decrypt your identity.
              </span>
            </div>
            <div className="field">
              <label>Confirm Credential</label>
              <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </div>

            {error && <div className="init-error">{error}</div>}

            <button className="btn primary" style={{ width: "100%", marginTop: 6 }} onClick={submit} disabled={busy}>
              {busy ? "Establishing identity…" : "Establish Creator Identity"}
            </button>

            <div className="init-alt">
              Already the owner on another device or a previous install?{" "}
              <button
                type="button"
                className="linklike"
                onClick={() => {
                  setError("");
                  setStep("restore");
                }}
              >
                Restore from a backup
              </button>
            </div>
          </>
        ) : step === "restore" ? (
          <>
            {!restoredName ? (
              <>
                <p className="init-lead">
                  Restore ownership from an identity backup you exported earlier
                  (<span className="mono">sable-identity-backup-*.json</span>). The backup is
                  encrypted — you'll still confirm with your credential to act as owner.
                </p>
                <label className="btn primary" style={{ width: "100%", textAlign: "center", cursor: "pointer" }}>
                  {busy ? "Restoring…" : "Choose backup file…"}
                  <input
                    type="file"
                    accept="application/json,.json"
                    style={{ display: "none" }}
                    disabled={busy}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void restoreFromFile(f);
                    }}
                  />
                </label>
                {error && <div className="init-error">{error}</div>}
                <div className="init-alt">
                  <button type="button" className="linklike" onClick={() => { setError(""); setStep("form"); }}>
                    ← Back to establishing a new identity
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="init-lead">
                  Welcome back, <b>{restoredName}</b>. Your ownership has been restored on this device.
                  Verify with your credential from <b>System → Identity</b> whenever you need owner
                  privileges.
                </p>
                <button className="btn primary" style={{ width: "100%" }} onClick={onEnter}>
                  Enter Sable
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <p className="init-lead">
              Your identity is established. <b>Save this recovery code now</b> — it is shown once and
              is the only way to regain owner control if you lose your credential. Sable does not
              store it in a recoverable form and cannot show it again.
            </p>
            <div className="recovery-code mono">{recoveryCode}</div>
            <label className="init-check">
              <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
              I have saved my recovery code somewhere safe.
            </label>
            <button className="btn primary" style={{ width: "100%" }} onClick={onEnter} disabled={!ack}>
              Enter Sable
            </button>
          </>
        )}
      </div>
    </div>
  );
}
