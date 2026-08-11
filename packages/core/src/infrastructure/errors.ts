/**
 * Turning raw failures into categorized, human-readable outcomes. A product an
 * owner trusts never shows them a stack trace; it says what went wrong, in plain
 * terms, and (when useful) what to do about it. Categories also let higher layers
 * react differently — retry a network blip, prompt for a missing key, surface a
 * permission denial as a choice rather than an error.
 */
export type ErrorCategory =
  | "network"
  | "provider-not-ready"
  | "timeout"
  | "permission"
  | "not-found"
  | "rate-limit"
  | "cancelled"
  | "validation"
  | "unknown";

export interface ClassifiedError {
  category: ErrorCategory;
  /** A calm, plain-language message safe to show the owner. */
  message: string;
  /** Whether retrying the same operation might succeed. */
  retryable: boolean;
}

function messageOf(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  return String(err);
}

export function classifyError(err: unknown): ClassifiedError {
  const raw = messageOf(err);
  const m = raw.toLowerCase();
  const name = err instanceof Error ? err.name : "";

  if (name === "AbortError" || m.includes("aborted") || m.includes("cancelled") || m.includes("canceled")) {
    return { category: "cancelled", message: "The request was cancelled.", retryable: false };
  }
  if (name === "ProviderNotReadyError" || m.includes("not ready") || m.includes("is not ready")) {
    return {
      category: "provider-not-ready",
      message: "The model isn't ready yet — check that it's configured and running (e.g. Ollama is up and the model is pulled).",
      retryable: true,
    };
  }
  if (m.includes("timeout") || m.includes("timed out") || m.includes("etimedout")) {
    return { category: "timeout", message: "That took too long to respond. Please try again.", retryable: true };
  }
  if (m.includes("429") || m.includes("rate limit") || m.includes("too many requests")) {
    return { category: "rate-limit", message: "The service is rate-limiting requests. Give it a moment and retry.", retryable: true };
  }
  if (m.includes("permission denied") || m.includes("not authorized") || m.includes("forbidden") || m.includes("401") || m.includes("403")) {
    return { category: "permission", message: "That action wasn't authorized.", retryable: false };
  }
  if (m.includes("404") || m.includes("not found") || m.includes("enoent")) {
    return { category: "not-found", message: "The requested resource wasn't found.", retryable: false };
  }
  if (
    m.includes("failed to fetch") ||
    m.includes("network") ||
    m.includes("econnrefused") ||
    m.includes("econnreset") ||
    m.includes("enotfound") ||
    m.includes("fetch failed")
  ) {
    return { category: "network", message: "Couldn't reach the service — check the connection and that it's running.", retryable: true };
  }
  if (m.includes("invalid") || m.includes("validation") || m.includes("schema") || m.includes("required")) {
    return { category: "validation", message: "Something about the request was invalid.", retryable: false };
  }
  return { category: "unknown", message: "Something went wrong. Please try again.", retryable: true };
}
