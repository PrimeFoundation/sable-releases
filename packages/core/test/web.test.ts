import { describe, it, expect } from "vitest";
import { Permission } from "@sable/shared";
import { WebFetchTool, WebSearchTool, toCitations, type NetProvider } from "../src/tools/web.js";
import { ToolRegistry } from "../src/tools/ToolRegistry.js";
import { EventBus } from "../src/events/EventBus.js";
import { PermissionManager, DenyByDefaultBroker } from "../src/permissions/PermissionManager.js";

const net: NetProvider = {
  async fetchUrl(url) {
    return { ok: true, status: 200, url, title: "Example", text: "Example Domain body text" };
  },
  async webSearch(query) {
    return { ok: true, results: [{ title: `Result for ${query}`, url: "https://example.com" }] };
  },
};

describe("Web tools", () => {
  it("web_fetch and web_search declare EXTERNAL_ACTION", () => {
    expect(new WebFetchTool(net).permissions).toContain(Permission.EXTERNAL_ACTION);
    expect(new WebSearchTool(net).permissions).toContain(Permission.EXTERNAL_ACTION);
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

  it("is blocked by the default deny policy (owner must approve)", async () => {
    const events = new EventBus();
    const pm = new PermissionManager(events, new DenyByDefaultBroker());
    const reg = new ToolRegistry(events, pm);
    reg.register(new WebSearchTool(net));
    const res = await reg.execute("web_search", { query: "sable" });
    expect(res.ok).toBe(false);
    expect(res.error).toBe("Permission denied");
  });
});
