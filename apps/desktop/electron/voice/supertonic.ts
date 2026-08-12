import * as ort from "onnxruntime-node";
import fs from "node:fs";
import path from "node:path";
import type { Pcm, SynthRequest, VoiceEngine } from "./types.js";
import { resolveEngineDir, missingReport } from "./models.js";

/**
 * Supertonic 3 — Sable's primary voice. Faithful port of the official
 * supertone-inc/supertonic ONNX pipeline (web/helper.js) to onnxruntime-node:
 * duration_predictor → text_encoder → vector_estimator (flow-matching denoiser)
 * → vocoder, with a Unicode codepoint tokenizer (no phonemizer). Fully offline.
 *
 * Verified end-to-end against Supertone/supertonic-3 assets before wiring in.
 */

const AVAILABLE_LANGS = new Set([
  "en","ko","ja","ar","bg","cs","da","de","el","es","et","fi","fr","hi","hr","hu","id","it",
  "lt","lv","nl","pl","pt","ro","ru","sk","sl","sv","tr","uk","vi","na",
]);

// The four models + the two config/asset files that must be present.
const REQUIRED = [
  "onnx/duration_predictor.onnx",
  "onnx/text_encoder.onnx",
  "onnx/vector_estimator.onnx",
  "onnx/vocoder.onnx",
  "onnx/tts.json",
  "onnx/unicode_indexer.json",
];

interface Cfgs {
  ae: { sample_rate: number; base_chunk_size: number };
  ttl: { chunk_compress_factor: number; latent_dim: number };
}

function preprocessText(input: string, lang: string): string {
  let text = input.normalize("NFKD");
  const emoji =
    /[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FA6F}\u{1FA70}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F1E6}-\u{1F1FF}]+/gu;
  text = text.replace(emoji, "");
  const rep: Record<string, string> = {
    "–": "-", "‑": "-", "—": "-", _: " ", "“": '"', "”": '"', "‘": "'", "’": "'",
    "´": "'", "`": "'", "[": " ", "]": " ", "|": " ", "/": " ", "#": " ", "→": " ", "←": " ",
  };
  for (const [k, v] of Object.entries(rep)) text = text.replaceAll(k, v);
  text = text.replace(/[♥☆♡©\\]/g, "");
  const ex: Record<string, string> = { "@": " at ", "e.g.,": "for example, ", "i.e.,": "that is, " };
  for (const [k, v] of Object.entries(ex)) text = text.replaceAll(k, v);
  text = text
    .replace(/ ,/g, ",").replace(/ \./g, ".").replace(/ !/g, "!").replace(/ \?/g, "?")
    .replace(/ ;/g, ";").replace(/ :/g, ":").replace(/ '/g, "'");
  while (text.includes('""')) text = text.replace('""', '"');
  while (text.includes("''")) text = text.replace("''", "'");
  text = text.replace(/\s+/g, " ").trim();
  if (!/[.!?;:,'"')\]}…。」』】〉》›»]$/.test(text)) text += ".";
  if (!AVAILABLE_LANGS.has(lang)) lang = "en";
  return `<${lang}>${text}</${lang}>`;
}

function lengthToMask(lengths: number[], maxLen: number): number[][][] {
  return lengths.map((len) => {
    const row = new Array(maxLen).fill(0);
    for (let j = 0; j < Math.min(len, maxLen); j++) row[j] = 1;
    return [row];
  });
}

export class SupertonicEngine implements VoiceEngine {
  readonly id = "supertonic" as const;
  readonly displayName = "Supertonic 3";
  ready = false;
  detail?: string;
  /** Diffusion steps — set from VoiceConfig; higher = better quality, slower. */
  totalStep = 16;

  private dir: string | null = null;
  private cfgs!: Cfgs;
  private indexer!: number[];
  private dp!: ort.InferenceSession;
  private te!: ort.InferenceSession;
  private ve!: ort.InferenceSession;
  private vo!: ort.InferenceSession;
  private styleCache = new Map<string, { ttl: ort.Tensor; dp: ort.Tensor }>();

  async load(): Promise<void> {
    const dir = resolveEngineDir("supertonic", REQUIRED);
    if (!dir) {
      const { missing } = missingReport("supertonic", REQUIRED);
      this.detail = `Supertonic assets not found (missing: ${missing.slice(0, 3).join(", ")}${missing.length > 3 ? "…" : ""})`;
      throw new Error(this.detail);
    }
    this.dir = dir;
    const onnx = path.join(dir, "onnx");
    this.cfgs = JSON.parse(fs.readFileSync(path.join(onnx, "tts.json"), "utf8")) as Cfgs;
    this.indexer = JSON.parse(fs.readFileSync(path.join(onnx, "unicode_indexer.json"), "utf8")) as number[];
    const opt: ort.InferenceSession.SessionOptions = { executionProviders: ["cpu"], graphOptimizationLevel: "all" };
    // Load the four sessions once; they stay resident for the app's lifetime.
    this.dp = await ort.InferenceSession.create(path.join(onnx, "duration_predictor.onnx"), opt);
    this.te = await ort.InferenceSession.create(path.join(onnx, "text_encoder.onnx"), opt);
    this.ve = await ort.InferenceSession.create(path.join(onnx, "vector_estimator.onnx"), opt);
    this.vo = await ort.InferenceSession.create(path.join(onnx, "vocoder.onnx"), opt);
    this.ready = true;
    this.detail = undefined;
  }

  voices(): string[] {
    if (!this.dir) return [];
    try {
      return fs
        .readdirSync(path.join(this.dir, "voice_styles"))
        .filter((f) => f.toLowerCase().endsWith(".json"))
        .map((f) => f.replace(/\.json$/i, ""))
        .sort();
    } catch {
      return [];
    }
  }

  private style(voice: string): { ttl: ort.Tensor; dp: ort.Tensor } {
    const cached = this.styleCache.get(voice);
    if (cached) return cached;
    const p = path.join(this.dir!, "voice_styles", `${voice}.json`);
    const raw = JSON.parse(fs.readFileSync(p, "utf8")) as {
      style_ttl: { dims: number[]; data: number[] };
      style_dp: { dims: number[]; data: number[] };
    };
    const ttl = new ort.Tensor("float32", Float32Array.from(raw.style_ttl.data.flat(Infinity) as number[]), raw.style_ttl.dims);
    const dp = new ort.Tensor("float32", Float32Array.from(raw.style_dp.data.flat(Infinity) as number[]), raw.style_dp.dims);
    const s = { ttl, dp };
    this.styleCache.set(voice, s);
    return s;
  }

  async synth(req: SynthRequest): Promise<Pcm> {
    if (!this.ready) throw new Error("supertonic not loaded");
    const voice = req.voice && this.voices().includes(req.voice) ? req.voice : (this.voices()[0] ?? "F1");
    const speed = req.speed && req.speed > 0 ? req.speed : 1.0;
    const totalStep = Math.max(1, Math.floor(this.totalStep));
    const style = this.style(voice);
    const sr = this.cfgs.ae.sample_rate;

    const p = preprocessText(req.text, "en");
    const ids: number[] = [];
    for (let j = 0; j < p.length; j++) {
      const cp = p.codePointAt(j)!;
      ids.push(cp < this.indexer.length ? this.indexer[cp]! : -1);
    }
    const L = ids.length;
    const idsTensor = new ort.Tensor("int64", BigInt64Array.from(ids.map((x) => BigInt(x))), [1, L]);
    const mask = lengthToMask([L], L);
    const maskTensor = new ort.Tensor("float32", Float32Array.from(mask.flat(2)), [1, 1, L]);

    const dpOut = await this.dp.run({ text_ids: idsTensor, style_dp: style.dp, text_mask: maskTensor });
    const duration = (Array.from(dpOut.duration!.data as Float32Array) as number[]).map((d) => d / speed);

    const teOut = await this.te.run({ text_ids: idsTensor, style_ttl: style.ttl, text_mask: maskTensor });
    const textEmb = teOut.text_emb!;

    let { xt, latentMask } = this.sampleNoisyLatent(
      duration, sr, this.cfgs.ae.base_chunk_size, this.cfgs.ttl.chunk_compress_factor, this.cfgs.ttl.latent_dim,
    );
    const latentMaskTensor = new ort.Tensor("float32", Float32Array.from(latentMask.flat(2)), [1, 1, latentMask[0]![0]!.length]);
    const totalStepTensor = new ort.Tensor("float32", new Float32Array(1).fill(totalStep), [1]);

    for (let step = 0; step < totalStep; step++) {
      if (req.signal?.aborted) throw new Error("aborted");
      const csT = new ort.Tensor("float32", new Float32Array(1).fill(step), [1]);
      const xtT = new ort.Tensor("float32", Float32Array.from(xt.flat(2)), [1, xt[0]!.length, xt[0]![0]!.length]);
      const out = await this.ve.run({
        noisy_latent: xtT, text_emb: textEmb, style_ttl: style.ttl, latent_mask: latentMaskTensor,
        text_mask: maskTensor, current_step: csT, total_step: totalStepTensor,
      });
      const den = Array.from(out.denoised_latent!.data as Float32Array) as number[];
      const dDim = xt[0]!.length, dLen = xt[0]![0]!.length;
      xt = [];
      let idx = 0;
      for (let d = 0; d < dDim; d++) {
        const row: number[] = [];
        for (let t = 0; t < dLen; t++) row.push(den[idx++]!);
        (xt[0] ??= []).push(row);
      }
      xt = [xt[0]!];
    }

    const finalT = new ort.Tensor("float32", Float32Array.from(xt.flat(2)), [1, xt[0]!.length, xt[0]![0]!.length]);
    const voOut = await this.vo.run({ latent: finalT });
    const full = voOut.wav_tts!.data as Float32Array;
    const wavLen = Math.min(full.length, Math.floor(sr * duration[0]!));
    return { pcm: full.slice(0, wavLen), sampleRate: sr };
  }

  private sampleNoisyLatent(
    duration: number[], sr: number, baseChunk: number, chunkCompress: number, latentDim: number,
  ): { xt: number[][][]; latentMask: number[][][] } {
    const maxDur = Math.max(...duration);
    const wavLenMax = Math.floor(maxDur * sr);
    const wavLengths = duration.map((d) => Math.floor(d * sr));
    const chunkSize = baseChunk * chunkCompress;
    const latentLen = Math.floor((wavLenMax + chunkSize - 1) / chunkSize);
    const latentDimVal = latentDim * chunkCompress;
    const batch: number[][] = [];
    for (let d = 0; d < latentDimVal; d++) {
      const row: number[] = [];
      for (let t = 0; t < latentLen; t++) {
        const u1 = Math.max(0.0001, Math.random()), u2 = Math.random();
        row.push(Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2));
      }
      batch.push(row);
    }
    const xt = [batch];
    const latentLengths = wavLengths.map((l) => Math.floor((l + chunkSize - 1) / chunkSize));
    const latentMask = lengthToMask(latentLengths, latentLen);
    for (let d = 0; d < latentDimVal; d++)
      for (let t = 0; t < latentLen; t++) xt[0]![d]![t]! *= latentMask[0]![0]![t]!;
    return { xt, latentMask };
  }
}
