import { describe, it, expect, vi, afterEach } from "vitest";
import { OllamaProvider } from "../src/models/providers/OllamaProvider.js";

afterEach(() => vi.unstubAllGlobals());

describe("Vision: image passthrough (OllamaProvider)", () => {
  it("sends per-message images to the model in the chat body", async () => {
    let sentBody: { messages: { role: string; content: string; images?: string[] }[] } | undefined;
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      sentBody = JSON.parse(init.body);
      return { ok: true, json: async () => ({ message: { content: "I see a cat." } }) };
    });

    const p = new OllamaProvider();
    const res = await p.complete({
      messages: [{ role: "user", content: "What's in this image?", images: ["BASE64DATA"] }],
    });

    expect(res.content).toBe("I see a cat.");
    const userMsg = sentBody!.messages.find((m) => m.role === "user");
    expect(userMsg?.images).toEqual(["BASE64DATA"]);
  });

  it("omits the images field entirely for text-only messages", async () => {
    let sentBody: { messages: { images?: string[] }[] } | undefined;
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      sentBody = JSON.parse(init.body);
      return { ok: true, json: async () => ({ message: { content: "ok" } }) };
    });

    const p = new OllamaProvider();
    await p.complete({ messages: [{ role: "user", content: "hello" }] });
    expect(sentBody!.messages.every((m) => m.images === undefined)).toBe(true);
  });
});
