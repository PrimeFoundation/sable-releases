import { describe, it, expect } from "vitest";
import { Permission } from "@sable/shared";
import { WebFetchTool, WebSearchTool, toCitations, type NetProvider } from "../src/tools/web.js";
import { ToolRegistry } from "../src/tools/ToolRegistry.js";
import { EventBus } from "../src/events/EventBus.js";
import { PermissionManager } from "../src/permissions/PermissionManager.js";

const net: NetProvider = {
  async fetchUrl(url) {
    return { ok: true, status: 200, url, title: "Example", text: "Example Domain body text" };
  },
  async webSearch(query) {
    return { ok: true, results: [{ title: `Result for ${query}`, url: "https://example.com" }] };
  },
};

describe("Web tools", () => {
  it("web_fetch and web_search declare RESEARCH_WEB (read-only, granted + budgeted)", () => {
    // Read-only web queries are a core research capability — granted by default and
    // budgeted, NOT owner-approved per call (which would stall autonomous research).
    expect(new WebFetchTool(net).permissions).toContain(Permission.RESEARCH_WEB);
    expect(new WebSearchTool(net).permissions).toContain(Permission.RESEARCH_WEB);
  });

  it("numbers search results into citations", async () => {
    expect(toCitations([{ title: "A", url: "u1" }, { title: "B", url: "u2" }])).toEqual([
      { n: 1, title: "A", url: "u1" },
      { n: 2, title: "B", url: "u2" },
    ]);
    const events = new EventBus();
    const reg = new ToolRegistry(events, new PermissionManager(events, { async request() { return true; } }));
    reg.register(new WebSearchTool(net));
    const res = await reg.execute("web_search", { query: "sable" });
    expect(res.ok).toBe(true);
    expect((res.data as { sources: { n: number }[] }).sources[0]!.n).toBe(1);
  });

  it("returns page text when permission is granted", async () => {
    const events = new EventBus();
    const pm = new PermissionManager(events, { async request() { return true; } });
    const reg = new ToolRegistry(events, pm);
    reg.register(new WebFetchTool(net));
    const res = await reg.execute("web_fetch", { url: "https://example.com" });
    expect(res.ok).toBe(true);
    expect((res.data as { text: string }).text).toMatch(/Example Domain/);
  });

  it("runs under the default policy WITHOUT an approval prompt (RESEARCH_WEB is granted)", async () => {
    // A broker that would REJECT any escalation — proves web research never routes
    // to the broker (no popup), because RESEARCH_WEB is granted in DEFAULT_POLICY.
    const events = new EventBus();
    let brokerCalled = false;
    const pm = new PermissionManager(events, { async request() { brokerCalled = true; return false; } });
    const reg = new ToolRegistry(events, pm);
    reg.register(new WebSearchTool(net));
    const res = await reg.execute("web_search", { query: "sable" });
    expect(res.ok).toBe(true);
    expect(brokerCalled).toBe(false); // no approval prompt for a read-only web query
  });
});
