import type { ScheduledTask } from "@sable/core";

function scheduleLabel(s: ScheduledTask["schedule"]): string {
  switch (s.kind) {
    case "once":
      return `Once · ${new Date(s.at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}`;
    case "interval":
      return `Every ${Math.round(s.everyMs / 60000)} min`;
    case "daily":
      return `Daily · ${String(s.hour).padStart(2, "0")}:${String(s.minute).padStart(2, "0")}`;
    case "weekly": {
      const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      return `Weekly · ${days[s.day] ?? "?"} ${String(s.hour).padStart(2, "0")}:${String(s.minute).padStart(2, "0")}`;
    }
  }
}

function when(t: number): string {
  const d = t - Date.now();
  if (d < 0) return "due now";
  const m = Math.round(d / 60000);
  if (m < 60) return `in ${m}m`;
  const h = Math.round(m / 60);
  if (h < 48) return `in ${h}h`;
  return new Date(t).toLocaleDateString([], { month: "short", day: "numeric" });
}

/**
 * Tasks = Sable's standing scheduled intentions (reminders, recurring work,
 * monitoring). Ordinary back-and-forth conversation is NOT a task and never shows
 * here. Ask her to "remind me…" or "every Sunday…" and it appears below.
 */
export function TasksView({ scheduled, onRemove }: { scheduled: ScheduledTask[]; onRemove: (id: string) => void }) {
  return (
    <>
      <header className="work-head">
        <span className="title">Tasks</span>
        <span className="subtitle">Sable's scheduled and recurring work.</span>
      </header>
      <div className="work-body">
        <div className="page page-narrow">
          {scheduled.length === 0 ? (
            <div className="empty-state-block">
              <div className="empty-state-title">No scheduled tasks</div>
              <p className="empty-state-text">
                Ask Sable to do something later or on a schedule — "remind me in an hour," or
                "every Sunday, review the project" — and it will appear here.
              </p>
            </div>
          ) : (
            <div className="chat-list">
              {scheduled.map((t) => (
                <div className="sched-row" key={t.id}>
                  <span className={`dot ${t.enabled ? "ok" : "idle"}`} />
                  <div className="sched-main">
                    <span className="sched-label">{t.label || t.prompt}</span>
                    <span className="sched-meta">{scheduleLabel(t.schedule)} · next {when(t.nextRun)}</span>
                  </div>
                  <button className="head-del" title="Remove this scheduled task" onClick={() => onRemove(t.id)}>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13" />
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
