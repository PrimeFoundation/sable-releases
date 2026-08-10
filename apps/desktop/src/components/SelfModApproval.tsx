import type { PendingSelfMod } from "../state/useSable";

interface Props {
  pending: PendingSelfMod;
  onDecide: (approved: boolean) => void;
}

/**
 * The self-modification approval gate. Sable is asking to change a PROTECTED
 * part of itself (its permissions, identity, privacy, or egress boundary).
 * Higher stakes than an ordinary permission prompt, so it's called out clearly.
 * Even on approval, the change is still validated on an isolated branch before
 * anything is kept.
 */
export function SelfModApproval({ pending, onDecide }: Props) {
  return (
    <div className="perm-overlay">
      <div className="perm-card selfmod">
        <div className="perm-head">
          <span className="dot err live" />
          <span className="eyebrow">Self-Modification — Owner Approval</span>
        </div>
        <div className="perm-body">
          <div className="perm-cap">{pending.permission}</div>
          <p className="perm-reason">{pending.reason}</p>
          <div className="perm-note">
            This change touches a protected part of Sable. It will be validated on an isolated branch and kept
            only if tests and typecheck pass — but you are approving that it may be applied at all.
          </div>
        </div>
        <div className="perm-actions">
          <button className="btn" onClick={() => onDecide(false)}>
            Deny
          </button>
          <button className="btn primary" onClick={() => onDecide(true)}>
            Approve this change
          </button>
        </div>
      </div>
    </div>
  );
}
