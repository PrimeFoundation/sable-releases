import { z } from "zod";
import { Permission } from "@sable/shared";
import type { Tool, ToolResult } from "./Tool.js";

/**
 * The seam to privileged network access. Core never fetches directly — a host
 * (the Electron main process) supplies this. That keeps the renderer sandboxed
 * and puts all outbound requests in one auditable place. In headless/test
 * contexts there is no NetProvider, so the web tools simply aren't registered.
 */
export interface NetProvider {
  fetchUrl(url: string): Promise<{
    ok: boolean;
    status?: number;
    url?: string;
    title?: string;
    text?: string;
    error?: string;
  }>;
  webSearch(query: string): Promise<{
    ok: boolean;
    results: { title: string; url: string }[];
    error?: string;
  }>;
}

/** Read a public web page. RESEARCH_WEB — read-only network query, granted + budgeted (no prompt). */
export class WebFetchTool implements Tool<{ url: string }> {
  name = "web_fetch";
  description = "Fetch and read the text content of a public web page by its URL.";
  permissions = [Permission.RESEARCH_WEB];
  schema = z.object({ url: z.string() });

  constructor(private readonly net: NetProvider) {}

  async execute(input: { url: string }): Promise<ToolResult> {
    const r = await this.net.fetchUrl(input.url);
    return r.ok
      ? { ok: true, data: { title: r.title, url: r.url, status: r.status, text: r.text } }
      : { ok: false, error: r.error ?? "fetch failed" };
  }
}

/** Number search results into a citation-ready form: [1], [2], … with URLs. */
export function toCitations(results: { title: string; url: string }[]): { n: number; title: string; url: string }[] {
  return results.map((r, i) => ({ n: i + 1, title: r.title, url: r.url }));
}

/** Search the web for result titles + URLs. RESEARCH_WEB — read-only, granted + budgeted (no prompt). */
export class WebSearchTool implements Tool<{ query: string }> {
  name = "web_search";
  description =
    "Search the web and return numbered sources (title + URL). When you use a result in your answer, CITE it " +
    "with its number, e.g. [1], and list the sources you used. Ground claims in these results rather than guessing.";
  permissions = [Permission.RESEARCH_WEB];
  schema = z.object({ query: z.string() });

  constructor(private readonly net: NetProvider) {}

  async execute(input: { query: string }): Promise<ToolResult> {
    const r = await this.net.webSearch(input.query);
    return r.ok
      ? { ok: true, data: { sources: toCitations(r.results) } }
      : { ok: false, error: r.error ?? "search failed" };
  }
}
