import type { HudActivity, ActivityKind } from "../state/useVisualState";

/**
 * The activity HUD — floating panels that appear only while Sable is actually doing
 * something, then fade when it completes. Driven entirely by real events (see
 * useVisualState). A priority cap keeps it from ever becoming clutter: at most
 * MAX_PANELS show, most-important first; the rest collapse into a count.
 */

const MAX_PANELS = 3;

/** Higher = more important; wins a slot + sorts to the top. */
const PRIORITY: Record<ActivityKind, number> = {
  guardians: 100,
  cognition: 80,
  forge: 70,
  research: 60,
  tool: 55,
  vault: 40,
  memory: 30,
};

const ICON: Record<ActivityKind, string> = {
  guardians: "◈",
  cognition: "◇",
  forge: "▲",
  research: "◎",
  tool: "▸",
  vault: "❖",
  memory: "○",
};

export function ActivityHud({ activities }: { activities: HudActivity[] }) {
  if (activities.length === 0) return null;
  const sorted = [...activities].sort((a, b) => PRIORITY[b.kind] - PRIORITY[a.kind]);
  const shown = sorted.slice(0, MAX_PANELS);
  const overflow = sorted.length - shown.length;

  return (
    <div className="hud" aria-live="polite">
      {shown.map((a) => (
        <div key={a.kind} className={`hud-panel ${a.kind}`}>
          <div className="hud-head">
            <span className="hud-ico" aria-hidden>{ICON[a.kind]}</span>
            <span className="hud-label">{a.label}</span>
            {a.status && <span className="hud-status">{a.status}</span>}
          </div>
          {typeof a.progress === "number" && (
            <div className="hud-bar" role="progressbar" aria-valuenow={Math.round(a.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
              <span style={{ width: `${Math.round(a.progress * 100)}%` }} />
            </div>
          )}
        </div>
      ))}
      {overflow > 0 && <div className="hud-more">+{overflow} more</div>}
    </div>
  );
}
