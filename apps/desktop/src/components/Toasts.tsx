import type { Toast } from "../state/useSable";

interface Props {
  toasts: Toast[];
  onDismiss: (id: number) => void;
}

/** Bottom-right transient notifications for Sable's background activity. */
export function Toasts({ toasts, onDismiss }: Props) {
  if (toasts.length === 0) return null;
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div className={`toast ${t.tone}`} key={t.id} onClick={() => onDismiss(t.id)}>
          <span className={`dot ${t.tone === "good" ? "ok" : t.tone === "warn" ? "err" : "idle"}`} />
          <span className="toast-msg">{t.message}</span>
        </div>
      ))}
    </div>
  );
}
