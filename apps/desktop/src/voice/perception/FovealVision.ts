import type { VisualQuestionKind } from "@sable/core";

/**
 * Foveal (deliberate) vision: a local vision-language model (Florence-2 via
 * transformers.js, on onnxruntime) that runs ONLY when the owner explicitly asks
 * Sable to look at something — never continuously. It captions objects/scenes and
 * reads text (OCR). Loaded lazily and kept dormant otherwise; frames are processed
 * and discarded. Fully local once the model is cached; no cloud, no retention.
 */

export interface FovealAnswer {
  text: string;
  kind: VisualQuestionKind;
}

// Florence-2 task tokens per question kind.
const TASK: Record<VisualQuestionKind, string> = {
  object: "<MORE_DETAILED_CAPTION>",
  scene: "<MORE_DETAILED_CAPTION>",
  text: "<OCR>",
  face: "<DETAILED_CAPTION>",
};

const MODEL_ID = "onnx-community/Florence-2-base-ft";

type Florence = {
  model: { generate(args: Record<string, unknown>): Promise<unknown> };
  processor: {
    construct_prompts(task: string): string[];
    post_process_generation(text: string, task: string, size: { width: number; height: number }): Record<string, unknown>;
    (image: unknown, prompts: string[]): Promise<Record<string, unknown>>;
  };
  tokenizer: { batch_decode(seq: unknown, opts: Record<string, unknown>): string[] };
  RawImage: { fromCanvas(c: HTMLCanvasElement | OffscreenCanvas): Promise<{ size: { width: number; height: number } }> };
};

export class FovealVision {
  ready = false;
  loading = false;
  detail?: string;
  private f: Florence | null = null;

  /** Load the VLM lazily (first visual question). Idempotent. */
  async load(): Promise<boolean> {
    if (this.ready) return true;
    if (this.loading) return false;
    this.loading = true;
    try {
      const t = await import("@huggingface/transformers");
      // Prefer the bundled Florence-2 (served locally at ./hf/), fully offline.
      // Remote stays allowed so non-bundled models (e.g. Whisper) still work.
      try {
        const env = (t as unknown as { env: { allowLocalModels: boolean; localModelPath?: string } }).env;
        env.allowLocalModels = true;
        env.localModelPath = new URL("./hf/", document.baseURI).href;
      } catch {
        /* env shape differs — fall back to remote */
      }
      const mod = t as unknown as {
        Florence2ForConditionalGeneration: { from_pretrained(id: string, o: Record<string, unknown>): Promise<Florence["model"]> };
        AutoProcessor: { from_pretrained(id: string): Promise<Florence["processor"]> };
        AutoTokenizer: { from_pretrained(id: string): Promise<Florence["tokenizer"]> };
        RawImage: Florence["RawImage"];
      };
      const dtype = { embed_tokens: "fp16" as const, vision_encoder: "fp16" as const, encoder_model: "q4" as const, decoder_model_merged: "q4" as const };
      let model: Florence["model"];
      try {
        model = await mod.Florence2ForConditionalGeneration.from_pretrained(MODEL_ID, { dtype, device: "webgpu" });
      } catch (gpuErr) {
        // WebGPU can fail in Electron (fp16 support, driver) — fall back to wasm/CPU.
        // eslint-disable-next-line no-console
        console.warn("[perception] foveal WebGPU failed, using wasm:", gpuErr);
        model = await mod.Florence2ForConditionalGeneration.from_pretrained(MODEL_ID, {
          dtype: { ...dtype, vision_encoder: "q4" as const },
          device: "wasm",
        });
      }
      const [processor, tokenizer] = await Promise.all([
        mod.AutoProcessor.from_pretrained(MODEL_ID),
        mod.AutoTokenizer.from_pretrained(MODEL_ID),
      ]);
      this.f = { model, processor, tokenizer, RawImage: mod.RawImage };
      this.ready = true;
      this.detail = undefined;
      return true;
    } catch (e) {
      this.detail = `foveal vision unavailable: ${e instanceof Error ? e.message : String(e)}`;
      // eslint-disable-next-line no-console
      console.warn("[perception]", this.detail);
      return false;
    } finally {
      this.loading = false;
    }
  }

  /** Answer a visual question about a single captured frame. Throws on failure. */
  async answer(canvas: HTMLCanvasElement, kind: VisualQuestionKind): Promise<FovealAnswer> {
    if (!this.ready || !this.f) throw new Error("foveal not loaded");
    const f = this.f;
    const image = await f.RawImage.fromCanvas(canvas);
    const task = TASK[kind];
    const prompts = f.processor.construct_prompts(task);
    const inputs = await f.processor(image, prompts);
    const generated = await f.model.generate({ ...inputs, max_new_tokens: 256, num_beams: 1, do_sample: false });
    const decoded = f.tokenizer.batch_decode(generated, { skip_special_tokens: false })[0] ?? "";
    const parsed = f.processor.post_process_generation(decoded, task, image.size);
    const raw = (parsed[task] ?? "") as string;
    return { text: String(raw).trim(), kind };
  }

  close(): void {
    this.f = null;
    this.ready = false;
  }
}
