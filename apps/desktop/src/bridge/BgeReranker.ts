import { type Reranker, LexicalReranker } from "@sable/core";

/**
 * A local cross-encoder reranker (BGE) running fully on-device via transformers.js — the
 * precision upgrade over the built-in lexical reranker. A cross-encoder reads the query
 * and a candidate TOGETHER and scores how well the candidate actually answers it, which a
 * bi-encoder (embeddings) can't do. Same ONNX runtime the local Whisper voice already
 * uses, so nothing new is downloaded except the ~270MB reranker weights on first use.
 *
 * Opt-in and self-healing: the model loads lazily on the first rerank, and ANY failure
 * (offline, download blocked, inference error) transparently falls back to the lexical
 * reranker — retrieval never breaks, it just loses the extra sharpness until the model is
 * available. Because it degrades this way, it is always safe to install as the reranker.
 */
export class BgeReranker implements Reranker {
  readonly id = "bge-reranker-base";
  private readonly model = "Xenova/bge-reranker-base";
  private readonly fallback = new LexicalReranker();
  private engine: Promise<{
    tokenizer: (q: string[], opts: Record<string, unknown>) => Promise<unknown>;
    run: (inputs: unknown) => Promise<{ logits: { data: ArrayLike<number> } }>;
  } | null> | null = null;

  private load() {
    if (this.engine) return this.engine;
    this.engine = (async () => {
      try {
        const t = (await import("@huggingface/transformers")) as unknown as {
          AutoTokenizer: { from_pretrained: (m: string) => Promise<unknown> };
          AutoModelForSequenceClassification: { from_pretrained: (m: string, o: Record<string, unknown>) => Promise<unknown> };
          env: { allowLocalModels: boolean; backends: { onnx: { wasm: { wasmPaths?: string } } } };
        };
        t.env.allowLocalModels = false;
        try {
          t.env.backends.onnx.wasm.wasmPaths = new URL("./ort/", document.baseURI).href;
        } catch {
          /* older shape — ignore */
        }
        const tok = (await t.AutoTokenizer.from_pretrained(this.model)) as unknown as (
          q: string[],
          opts: Record<string, unknown>,
        ) => Promise<unknown>;
        const mdl = (await t.AutoModelForSequenceClassification.from_pretrained(this.model, {
          dtype: "q8", // quantized weights — smaller download, fast enough on CPU
        })) as unknown as (inputs: unknown) => Promise<{ logits: { data: ArrayLike<number> } }>;
        return { tokenizer: tok, run: mdl };
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn("[rerank] BGE unavailable, using lexical reranker:", e);
        return null;
      }
    })();
    return this.engine;
  }

  async rerank(query: string, documents: string[]): Promise<number[]> {
    if (documents.length === 0) return [];
    const engine = await this.load();
    if (!engine) return this.fallback.rerank(query, documents);
    try {
      // Batch every (query, candidate) pair through the cross-encoder in one pass.
      const inputs = await engine.tokenizer(Array(documents.length).fill(query), {
        text_pair: documents,
        padding: true,
        truncation: true,
      });
      const { logits } = await engine.run(inputs);
      const raw = Array.from(logits.data as ArrayLike<number>);
      // One relevance logit per pair → squash to [0,1].
      return documents.map((_, i) => sigmoid(raw[i] ?? 0));
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn("[rerank] BGE inference failed, using lexical reranker:", e);
      return this.fallback.rerank(query, documents);
    }
  }
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}
