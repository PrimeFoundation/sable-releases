/**
 * Privileged network access — runs ONLY in the Electron main process, where
 * there is no CORS/CSP restriction. The sandboxed renderer reaches this through
 * a narrow IPC surface, and every call is gated by Sable's EXTERNAL_ACTION
 * permission on the tool side. Hard caps on time and size keep it safe.
 */

import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";

const TIMEOUT_MS = 15_000;
const MAX_BYTES = 1_200 * 1024; // allow full articles (Readability trims to the real content)
const MAX_TEXT = 24_000;

export interface FetchResult {
  ok: boolean;
  status?: number;
  url?: string;
  title?: string;
  text?: string;
  error?: string;
}

export interface SearchResult {
  ok: boolean;
  results: { title: string; url: string }[];
  error?: string;
}

function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extract the CLEAN main article from a page via Mozilla Readability — strips nav,
 * ads, sidebars, and boilerplate, leaving dense, question-relevant prose (much
 * better evidence for Aeon's claims than a raw tag-strip). Falls back to the crude
 * htmlToText if Readability can't find a coherent article.
 */
function extractArticle(html: string, url: string): { title?: string; text: string } {
  try {
    const { document } = parseHTML(html);
    const article = new Readability(document as unknown as Document, { charThreshold: 200 }).parse();
    const clean = article?.textContent?.replace(/\s+/g, " ").trim();
    if (clean && clean.length > 250) {
      return { title: article?.title?.trim() || undefined, text: clean };
    }
  } catch {
    /* fall through to the crude extractor */
  }
  const title = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim();
  void url;
  return { title, text: htmlToText(html) };
}

/** Optional private meta-search backend (SearXNG) — set SABLE_SEARXNG_URL to enable. */
function searxngBase(): string | undefined {
  const u = process.env.SABLE_SEARXNG_URL;
  return u ? u.replace(/\/+$/, "") : undefined;
}
async function searxngSearch(query: string, signal: AbortSignal): Promise<{ title: string; url: string }[] | null> {
  const base = searxngBase();
  if (!base) return null;
  try {
    const res = await fetch(`${base}/search?q=${encodeURIComponent(query)}&format=json&safesearch=0`, {
      signal,
      headers: { "User-Agent": "Sable/0.2 (+local assistant)", Accept: "application/json" },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { results?: { title?: string; url?: string }[] };
    const results = (data.results ?? [])
      .map((r) => ({ title: (r.title ?? "").trim(), url: r.url ?? "" }))
      .filter((r) => r.title && r.url.startsWith("http"))
      .slice(0, 8);
    return results.length ? results : null;
  } catch {
    return null; // any failure → caller falls back to the default engine
  }
}

export async function fetchUrl(rawUrl: string): Promise<FetchResult> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return { ok: false, error: "Invalid URL" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, error: "Only http and https URLs are allowed" };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url.toString(), {
      signal: controller.signal,
      headers: { "User-Agent": "Sable/0.1 (+local assistant)" },
      redirect: "follow",
    });
    const contentType = res.headers.get("content-type") ?? "";
    const buf = Buffer.from(await res.arrayBuffer()).subarray(0, MAX_BYTES);
    let text = buf.toString("utf8");
    let title: string | undefined;
    if (contentType.includes("html")) {
      const extracted = extractArticle(text, res.url);
      title = extracted.title;
      text = extracted.text;
    }
    return { ok: true, status: res.status, url: res.url, title, text: text.slice(0, MAX_TEXT) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  } finally {
    clearTimeout(timer);
  }
}

export async function webSearch(query: string): Promise<SearchResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    // Prefer a private SearXNG meta-search (arXiv/PubMed/Wikipedia/70+ engines, no
    // keys, nothing leaks) when the owner has one running; else fall back to DDG.
    const searx = await searxngSearch(query, controller.signal);
    if (searx) return { ok: true, results: searx };

    const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
      signal: controller.signal,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; Sable/0.1)" },
    });
    const html = await res.text();
    const results: { title: string; url: string }[] = [];
    const re = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) && results.length < 6) {
      const href = m[1]!;
      const uddg = href.match(/uddg=([^&]+)/);
      const url = uddg ? decodeURIComponent(uddg[1]!) : href;
      const title = htmlToText(m[2]!);
      if (title && url.startsWith("http")) results.push({ title, url });
    }
    return { ok: results.length > 0, results, error: results.length ? undefined : "No results found" };
  } catch (e) {
    return { ok: false, results: [], error: e instanceof Error ? e.message : String(e) };
  } finally {
    clearTimeout(timer);
  }
}
