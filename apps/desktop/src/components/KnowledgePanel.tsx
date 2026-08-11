import { useRef, useState } from "react";

interface Props {
  available: boolean;
  docs: string[];
  onIngest: (docId: string, text: string) => Promise<number>;
  onRemove: (docId: string) => Promise<void>;
}

/**
 * The RAG ingestion surface: drop/pick a text file or paste text, and Sable
 * indexes it for semantic retrieval. Everything stays on-device.
 */
export function KnowledgePanel({ available, docs, onIngest, onRemove }: Props) {
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const ingest = async (docId: string, body: string) => {
    if (!docId.trim() || !body.trim()) return setMsg("Give the document a name and some content.");
    setBusy(true);
    setMsg("");
    try {
      const chunks = await onIngest(docId.trim(), body);
      setMsg(`Indexed “${docId.trim()}” (${chunks} chunk${chunks === 1 ? "" : "s"}).`);
      setName("");
      setText("");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Ingest failed.");
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (file: File) => {
    // PDFs are extracted to text in the main process; text/markdown read directly.
    if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") {
      const reader = window.sableNative?.readPdf;
      if (!reader) return setMsg("PDF reading isn't available in this build.");
      setBusy(true);
      setMsg("Reading PDF…");
      try {
        const buf = await file.arrayBuffer();
        let bin = "";
        const bytes = new Uint8Array(buf);
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
        const res = await reader(btoa(bin));
        if (!res.ok || !res.text) return setMsg(res.error ?? "Couldn't extract text from that PDF.");
        await ingest(file.name, res.text);
      } catch (e) {
        setMsg(e instanceof Error ? e.message : "PDF read failed.");
      } finally {
        setBusy(false);
      }
      return;
    }
    const body = await file.text();
    await ingest(file.name, body);
  };

  if (!available) {
    return (
      <>
        <div className="group-label">Knowledge (RAG)</div>
        <p className="help" style={{ maxWidth: 520 }}>
          Document knowledge is unavailable — it needs the local embedder. Pull it once with{" "}
          <span className="mono">ollama pull nomic-embed-text</span>, then restart.
        </p>
      </>
    );
  }

  return (
    <>
      <div className="group-label">Knowledge (RAG)</div>
      <p className="help" style={{ maxWidth: 560, marginBottom: 12 }}>
        Add your own documents and Sable automatically grounds its answers in them, with numbered
        citations — no need to ask it to search. Everything stays on-device. Paste text or pick a{" "}
        <span className="mono">.txt</span>/<span className="mono">.md</span>/<span className="mono">.pdf</span> file.
      </p>

      <div className="field" style={{ maxWidth: 560 }}>
        <label>Document name</label>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. project-notes" />
      </div>
      <div className="field" style={{ maxWidth: 560 }}>
        <label>Content</label>
        <textarea
          rows={5}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Paste text to index…"
          style={{
            padding: "11px 13px",
            borderRadius: "var(--r)",
            background: "var(--panel-2)",
            border: "1px solid var(--line-2)",
            fontSize: "13px",
            outline: "none",
            resize: "vertical",
            fontFamily: "inherit",
            color: "var(--text)",
          }}
        />
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button className="btn primary" disabled={busy} onClick={() => void ingest(name, text)}>
          {busy ? "Indexing…" : "Index document"}
        </button>
        <button className="btn" disabled={busy} onClick={() => fileRef.current?.click()}>
          Pick a file…
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".txt,.md,.markdown,.text,.pdf,text/plain,application/pdf"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void onFile(f);
            e.target.value = "";
          }}
        />
        {msg && <span className="help">{msg}</span>}
      </div>

      {docs.length > 0 && (
        <div className="audit" style={{ marginTop: 14, maxWidth: 560 }}>
          {docs.map((d) => (
            <div className="audit-row" key={d}>
              <span className="dot ok" />
              <span className="audit-label mono">{d}</span>
              <button className="linklike" onClick={() => void onRemove(d)}>
                remove
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
