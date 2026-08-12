import { useEffect, useState } from "react";
import { RELEASES, type Release } from "../data/patchNotes";

const SEEN_KEY = "sable:patchNotesSeen";

/** The most recent release version the user has opened (for the "New" badge). */
export function latestReleaseVersion(): string {
  return RELEASES[0]?.version ?? "";
}
export function patchNotesUnread(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) !== latestReleaseVersion();
  } catch {
    return false;
  }
}

function fmtDate(iso: string): string {
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}

const GROUPS: { key: keyof Release; label: string; tone: string }[] = [
  { key: "New", label: "New", tone: "var(--accent)" },
  { key: "Improved", label: "Improved", tone: "var(--text)" },
  { key: "Fixed", label: "Fixed", tone: "var(--text-dim)" },
  { key: "KnownIssues", label: "Known issues", tone: "var(--warn)" },
];

function ReleaseCard({ release, expanded, onToggle }: { release: Release; expanded: boolean; onToggle: () => void }) {
  return (
    <div className="release">
      <button className="release-head" onClick={onToggle} aria-expanded={expanded}>
        <span className="release-title">
          <span className="release-name">{release.title}</span>
          <span className="release-meta">v{release.version} · {fmtDate(release.date)}</span>
        </span>
        <span className={`chev${expanded ? " open" : ""}`}>›</span>
      </button>
      {expanded && (
        <div className="release-body">
          <p className="release-summary">{release.summary}</p>
          {GROUPS.map(({ key, label, tone }) => {
            const items = release[key] as string[] | undefined;
            if (!items || items.length === 0) return null;
            return (
              <div key={String(key)} className="release-group">
                <div className="release-group-label" style={{ color: tone }}>{label}</div>
                <ul className="release-list">
                  {items.map((it, i) => <li key={i}>{it}</li>)}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function PatchNotesView() {
  const [openVersion, setOpenVersion] = useState<string>(RELEASES[0]?.version ?? "");
  // Mark newest as seen on open (clears the sidebar "New" badge).
  useEffect(() => {
    try {
      localStorage.setItem(SEEN_KEY, latestReleaseVersion());
      window.dispatchEvent(new Event("sable:patchNotesSeen"));
    } catch {
      /* ignore */
    }
  }, []);

  return (
    <>
      <header className="work-head">
        <span className="title">Patch Notes</span>
        <span className="subtitle">A record of meaningful changes to Sable.</span>
      </header>
      <div className="work-body">
        <div className="page page-narrow">
          {RELEASES.length === 0 ? (
            <div className="empty-state">No updates yet. Sable will keep a record of meaningful changes here.</div>
          ) : (
            <div className="release-list-wrap">
              {RELEASES.map((r) => (
                <ReleaseCard
                  key={r.version}
                  release={r}
                  expanded={openVersion === r.version}
                  onToggle={() => setOpenVersion((v) => (v === r.version ? "" : r.version))}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
