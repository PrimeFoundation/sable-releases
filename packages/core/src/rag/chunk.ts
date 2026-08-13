/**
 * Splitting documents into retrievable chunks. Good chunks are the quiet half of
 * RAG quality: too big and retrieval is imprecise; too small and context is lost.
 * We pack whole paragraphs up to a size budget, hard-split any oversized
 * paragraph on sentence/word boundaries, and carry a little overlap between
 * chunks so a fact split across a boundary is still findable.
 */
export interface Chunk {
  index: number;
  text: string;
}

export interface ChunkOptions {
  /** Target maximum characters per chunk. */
  maxChars?: number;
  /** Characters of tail from the previous chunk to prepend (continuity). */
  overlap?: number;
}

function hardSplit(paragraph: string, maxChars: number): string[] {
  const out: string[] = [];
  // Prefer sentence boundaries; fall back to a hard character cut.
  const sentences = paragraph.match(/[^.!?]+[.!?]*\s*/g) ?? [paragraph];
  let buf = "";
  for (const s of sentences) {
    if (s.length > maxChars) {
      if (buf) { out.push(buf.trim()); buf = ""; }
      for (let i = 0; i < s.length; i += maxChars) out.push(s.slice(i, i + maxChars).trim());
      continue;
    }
    if (buf.length + s.length > maxChars) { out.push(buf.trim()); buf = s; }
    else buf += s;
  }
  if (buf.trim()) out.push(buf.trim());
  return out.filter(Boolean);
}

export function chunkText(text: string, opts: ChunkOptions = {}): Chunk[] {
  const maxChars = Math.max(100, opts.maxChars ?? 800);
  const overlap = Math.max(0, Math.min(opts.overlap ?? 120, maxChars - 1));
  const clean = text.replace(/\r\n/g, "\n").trim();
  if (!clean) return [];

  const paragraphs = clean.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const pieces: string[] = [];
  let buf = "";
  for (const p of paragraphs) {
    if (p.length > maxChars) {
      if (buf) { pieces.push(buf.trim()); buf = ""; }
      pieces.push(...hardSplit(p, maxChars));
      continue;
    }
    if (buf.length + p.length + 2 > maxChars) { if (buf) pieces.push(buf.trim()); buf = p; }
    else buf = buf ? `${buf}\n\n${p}` : p;
  }
  if (buf.trim()) pieces.push(buf.trim());

  // Apply overlap: prepend the tail of the previous piece to each chunk.
  const chunks: Chunk[] = [];
  for (let i = 0; i < pieces.length; i++) {
    const prevTail = i > 0 && overlap > 0 ? pieces[i - 1]!.slice(-overlap) + " " : "";
    chunks.push({ index: i, text: (prevTail + pieces[i]!).trim() });
  }
  return chunks;
}
