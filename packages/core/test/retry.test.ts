import { describe, it, expect } from "vitest";
import { withRetry, withFallback } from "../src/infrastructure/retry.js";

const noSleep = () => Promise.resolve();

describe("withRetry", () => {
  it("returns immediately on first success", async () => {
    let calls = 0;
    const r = await withRetry(async () => { calls++; return "ok"; }, { sleep: noSleep });
    expect(r).toBe("ok");
    expect(calls).toBe(1);
  });

  it("retries a transient failure then succeeds", async () => {
    let calls = 0;
    const r = await withRetry(
      async () => { calls++; if (calls < 3) throw new Error("flaky"); return "ok"; },
      { attempts: 3, sleep: noSleep },
    );
    expect(r).toBe("ok");
    expect(calls).toBe(3);
  });

  it("throws after exhausting attempts", async () => {
    let calls = 0;
    await expect(
      withRetry(async () => { calls++; throw new Error("down"); }, { attempts: 2, sleep: noSleep }),
    ).rejects.toThrow("down");
    expect(calls).toBe(2);
  });

  it("does not retry when shouldRetry says no", async () => {
    let calls = 0;
    await expect(
      withRetry(async () => { calls++; throw new Error("fatal"); }, {
        attempts: 5,
        sleep: noSleep,
        shouldRetry: (e) => !(e instanceof Error && e.message === "fatal"),
      }),
    ).rejects.toThrow("fatal");
    expect(calls).toBe(1); // gave up immediately
  });

  it("reports each retry and backs off with increasing delays", async () => {
    const delays: number[] = [];
    const retries: number[] = [];
    let calls = 0;
    await withRetry(async () => { calls++; if (calls < 3) throw new Error("x"); return 1; }, {
      attempts: 3,
      baseDelayMs: 100,
      sleep: async (ms) => { delays.push(ms); },
      onRetry: (_e, attempt) => retries.push(attempt),
    });
    expect(retries).toEqual([1, 2]);
    expect(delays).toEqual([100, 200]); // exponential
  });
});

describe("withFallback", () => {
  it("returns the first producer that succeeds", async () => {
    const r = await withFallback([
      async () => { throw new Error("primary down"); },
      async () => "backup",
    ]);
    expect(r).toBe("backup");
  });

  it("throws the last error when all fail", async () => {
    await expect(
      withFallback([
        async () => { throw new Error("a"); },
        async () => { throw new Error("b"); },
      ]),
    ).rejects.toThrow("b");
  });
});
