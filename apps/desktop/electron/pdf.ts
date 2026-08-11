/**
 * PDF text extraction in the main process (Node), via pdfjs-dist's legacy build.
 * Kept out of the sandboxed renderer — the renderer sends the PDF bytes, we
 * return plain text it can ingest into the knowledge base. Fully local; nothing
 * leaves the machine.
 */

export interface PdfResult {
  ok: boolean;
  text?: string;
  pages?: number;
  error?: string;
}

/** Extract the text of a PDF (base64) into a single string, page by page. */
export async function extractPdf(base64: string): Promise<PdfResult> {
  try {
    // Dynamic import so a missing/broken pdfjs never affects app startup.
    const { createRequire } = await import("node:module");
    const { pathToFileURL } = await import("node:url");
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    // pdfjs needs its worker code even for the main-thread fallback — point it at
    // the resolved worker file (from node_modules) rather than spawning one.
    const require = createRequire(import.meta.url);
    (pdfjs.GlobalWorkerOptions as { workerSrc?: string }).workerSrc = pathToFileURL(
      require.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs"),
    ).href;
    const data = new Uint8Array(Buffer.from(base64, "base64"));
    const doc = await pdfjs.getDocument({ data, isEvalSupported: false } as unknown as Parameters<typeof pdfjs.getDocument>[0]).promise;
    const parts: string[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const line = content.items
        .map((it) => (typeof (it as { str?: string }).str === "string" ? (it as { str: string }).str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (line) parts.push(line);
    }
    const text = parts.join("\n\n").trim();
    return text ? { ok: true, text, pages: doc.numPages } : { ok: false, error: "No extractable text (scanned/image PDF?)" };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
