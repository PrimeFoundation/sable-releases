/**
 * The Forge's long memory of its own repairs. Each fix is recorded under a
 * signature (the failing check + the files it touched); if the same regression
 * comes back, Sable knows it has fixed this before — a recurring break is a
 * signal (a fragile area, a bad fix, a flaky test) worth surfacing rather than
 * silently re-fixing forever. Pure + serializable; the host persists it.
 */
export interface FixRecord {
  signature: string;
  summary: string;
  firstAt: number;
  lastAt: number;
  /** How many times this same regression has been repaired. */
  count: number;
  /** The branch/commit of the most recent fix, if known. */
  ref?: string;
}

/** A stable signature for a regression: the check + the source files involved. */
export function regressionSignature(check: string, files: string[]): string {
  const norm = [...new Set(files.map((f) => f.replace(/\\/g, "/").trim()).filter(Boolean))].sort();
  return `${check}::${norm.join(",")}`;
}

export class RegressionMemory {
  private readonly fixes = new Map<string, FixRecord>();

  constructor(snapshot?: FixRecord[]) {
    for (const r of snapshot ?? []) this.fixes.set(r.signature, r);
  }

  /** Record a repair; returns the (possibly recurring) record. */
  record(signature: string, summary: string, now: number, ref?: string): FixRecord {
    const existing = this.fixes.get(signature);
    if (existing) {
      existing.summary = summary;
      existing.lastAt = now;
      existing.count += 1;
      if (ref) existing.ref = ref;
      return existing;
    }
    const rec: FixRecord = { signature, summary, firstAt: now, lastAt: now, count: 1, ref };
    this.fixes.set(signature, rec);
    return rec;
  }

  /** Have we repaired this exact regression before? */
  seen(signature: string): FixRecord | undefined {
    return this.fixes.get(signature);
  }

  /** True when this regression has recurred (fixed more than once). */
  isRecurring(signature: string): boolean {
    return (this.fixes.get(signature)?.count ?? 0) > 1;
  }

  list(): FixRecord[] {
    return [...this.fixes.values()].sort((a, b) => b.lastAt - a.lastAt);
  }

  /** Replace contents from a persisted snapshot (restore on startup). */
  load(snapshot: FixRecord[]): void {
    this.fixes.clear();
    for (const r of snapshot ?? []) this.fixes.set(r.signature, r);
  }

  snapshot(): FixRecord[] {
    return this.list();
  }
}
