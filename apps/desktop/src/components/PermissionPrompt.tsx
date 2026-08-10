import type { PendingPermission } from "../state/useSable";

interface Props {
  pending: PendingPermission;
  onDecide: (granted: boolean) => void;
}

/**
 * The approval gate. When Sable wants to use an escalated capability, this asks
 * the owner first. Nothing dangerous runs without an explicit yes.
 */
export function PermissionPrompt({ pending, onDecide }: Props) {
  return (
    <div className="perm-overlay">
      <div className="perm-card">
        <div className="perm-head">
          <span className="dot err live" />
          <span className="eyebrow">Permission Request</span>
        </div>
        <div className="perm-body">
          <div className="perm-cap">{pending.permission}</div>
          <p className="perm-reason">{pending.reason}</p>
          <div className="perm-by mono">requested by {pending.requestedBy}</div>
        </div>
        <div className="perm-actions">
          <button className="btn" onClick={() => onDecide(false)}>
            Deny
          </button>
          <button className="btn primary" onClick={() => onDecide(true)}>
            Approve once
          </button>
        </div>
      </div>
    </div>
  );
}
