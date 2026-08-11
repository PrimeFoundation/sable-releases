/**
 * Resilience primitives. Model calls, network fetches, and checks fail
 * transiently (a busy local model, a dropped socket); a single hiccup should not
 * fail a whole turn. `withRetry` re-attempts with exponential backoff; the sleep
 * is injectable so it is fully testable without real time.
 */

export interface RetryOptions {
  /** Total attempts including the first (default 3). */
  attempts?: number;
  /** First backoff delay; doubles each retry (default 300ms). */
  baseDelayMs?: number;
  /** Cap on any single backoff (default 4000ms). */
  maxDelayMs?: number;
  /** Decide whether an error is worth retrying (default: retry everything). */
  shouldRetry?: (err: unknown, attempt: number) => boolean;
  /** Observe each retry (for logging/metrics). */
  onRetry?: (err: unknown, attempt: number) => void;
  /** Injectable delay — tests pass a no-op; production uses real setTimeout. */
  sleep?: (ms: number) => Promise<void>;
}

const realSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export async function withRetry<T>(fn: () => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const attempts = Math.max(1, opts.attempts ?? 3);
  const base = opts.baseDelayMs ?? 300;
  const max = opts.maxDelayMs ?? 4000;
  const sleep = opts.sleep ?? realSleep;

  let lastErr: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const isLast = attempt >= attempts;
      if (isLast || (opts.shouldRetry && !opts.shouldRetry(err, attempt))) throw err;
      opts.onRetry?.(err, attempt);
      await sleep(Math.min(max, base * 2 ** (attempt - 1)));
    }
  }
  throw lastErr; // unreachable, but keeps the type honest
}

/**
 * Try each producer in order, returning the first success. Used for provider
 * fallback (primary model → backup). Throws the last error if all fail.
 */
export async function withFallback<T>(producers: Array<() => Promise<T>>): Promise<T> {
  if (producers.length === 0) throw new Error("withFallback: no producers given");
  let lastErr: unknown;
  for (const produce of producers) {
    try {
      return await produce();
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}
