import { useState } from "react";
import type { ActiveProfileInfo, IdentitySummary, Profile } from "@sable/core";

interface Props {
  profiles: Profile[];
  active: ActiveProfileInfo | null;
  identity: IdentitySummary | null;
  onSwitch: (id: string) => Promise<boolean>;
  onCreate: (name: string, guest: boolean) => Promise<unknown>;
  onRemove: (id: string) => Promise<void>;
  onVerifyOwner: (credential: string) => Promise<boolean>;
  onClose: () => void;
}

export function ProfilesModal({ profiles, active, identity, onSwitch, onCreate, onRemove, onVerifyOwner, onClose }: Props) {
  const ownerVerified = identity?.ownerVerified ?? false;
  const [ownerCred, setOwnerCred] = useState("");
  const [needOwnerAuth, setNeedOwnerAuth] = useState(false);
  const [newName, setNewName] = useState("");
  const [guest, setGuest] = useState(false);
  const [error, setError] = useState("");

  const trySwitch = async (id: string, isOwner: boolean) => {
    setError("");
    const ok = await onSwitch(id);
    if (!ok && isOwner) setNeedOwnerAuth(true);
  };

  const unlockAndSwitch = async () => {
    setError("");
    const ok = await onVerifyOwner(ownerCred);
    setOwnerCred("");
    if (!ok) return setError("Credential rejected.");
    setNeedOwnerAuth(false);
    const owner = profiles.find((p) => p.isOwner);
    if (owner) await onSwitch(owner.id);
  };

  const add = async () => {
    setError("");
    if (!newName.trim()) return;
    try {
      await onCreate(newName.trim(), guest);
      setNewName("");
      setGuest(false);
    } catch {
      setError("Only the authenticated owner can add profiles. Unlock owner in System → Identity.");
    }
  };

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Profiles</h2>
          <button className="close-x" onClick={onClose}>×</button>
        </div>
        <div className="modal-body">
          <p className="help">
            Each profile has its own private memory. Other profiles can only see the owner's
            <b> public</b> facts — never private or sensitive ones.
          </p>

          <div className="prof-list">
            {profiles.map((p) => (
              <div key={p.id} className={`prof-row${active?.id === p.id ? " active" : ""}`}>
                <div className="avatar-sq">{p.displayName.slice(0, 2).toUpperCase()}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="prof-name">{p.displayName}</div>
                  <div className="prof-role mono">{p.role}{p.isOwner ? " · you" : ""}</div>
                </div>
                {active?.id === p.id ? (
                  <span className="pill">Active</span>
                ) : (
                  <button className="btn" style={{ padding: "6px 12px" }} onClick={() => trySwitch(p.id, p.isOwner)}>
                    Switch
                  </button>
                )}
                {!p.isOwner && ownerVerified && (
                  <button className="close-x" title="Remove profile" onClick={() => onRemove(p.id)}>×</button>
                )}
              </div>
            ))}
          </div>

          {needOwnerAuth && (
            <div className="field" style={{ marginTop: 12 }}>
              <label>Owner credential</label>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  type="password"
                  placeholder="Enter owner credential to switch to owner"
                  value={ownerCred}
                  onChange={(e) => setOwnerCred(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && unlockAndSwitch()}
                  style={{ flex: 1 }}
                />
                <button className="btn primary" onClick={unlockAndSwitch}>Unlock</button>
              </div>
            </div>
          )}

          <div className="group-label">Add profile</div>
          {ownerVerified ? (
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <input
                placeholder="Profile name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                style={{ flex: 1, minWidth: 160 }}
              />
              <label className="mono" style={{ fontSize: 11, display: "flex", alignItems: "center", gap: 6 }}>
                <input type="checkbox" checked={guest} onChange={(e) => setGuest(e.target.checked)} /> Guest
              </label>
              <button className="btn primary" onClick={add}>Add</button>
            </div>
          ) : (
            <p className="help">Unlock the owner in <b>System → Identity</b> to add or remove profiles.</p>
          )}

          {error && <div className="init-error" style={{ marginTop: 10 }}>{error}</div>}
        </div>
      </div>
    </div>
  );
}
