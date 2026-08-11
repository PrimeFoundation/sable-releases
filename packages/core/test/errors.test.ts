import { describe, it, expect } from "vitest";
import { classifyError } from "../src/infrastructure/errors.js";

describe("classifyError", () => {
  const cases: Array<[unknown, string, boolean]> = [
    [Object.assign(new Error("x"), { name: "AbortError" }), "cancelled", false],
    [Object.assign(new Error("Provider \"ollama\" is not ready: no model"), { name: "ProviderNotReadyError" }), "provider-not-ready", true],
    [new Error("request timed out"), "timeout", true],
    [new Error("HTTP 429 too many requests"), "rate-limit", true],
    [new Error("permission denied"), "permission", false],
    [new Error("403 Forbidden"), "permission", false],
    [new Error("404 not found"), "not-found", false],
    [new Error("Failed to fetch"), "network", true],
    [new Error("ECONNREFUSED 127.0.0.1:11434"), "network", true],
    [new Error("invalid schema: field required"), "validation", false],
    [new Error("something weird"), "unknown", true],
    ["a plain string error", "unknown", true],
  ];

  it.each(cases)("classifies %o as its category", (err, category, retryable) => {
    const c = classifyError(err);
    expect(c.category).toBe(category);
    expect(c.retryable).toBe(retryable);
    expect(c.message.length).toBeGreaterThan(0);
    expect(c.message).not.toMatch(/Error:|stack|ECONN|429|403/); // no raw leakage
  });
});
