import { eyesCapabilities, assessFrameQuality, type EyesMode, type VisionEventKind, type VisualQuestionKind } from "@sable/core";
import { VisionProvider } from "./VisionProvider";
import { FovealVision } from "./FovealVision";
import type { DeviceManager } from "./DeviceManager";
import type { PerceptionController } from "./controller";

export interface LookResult {
  text?: string;
  /** A natural line asking for a clearer view (bad frame). */
  ask?: string;
  /** True when eyes are hard-off and Sable won't look without being turned on. */
  declined?: boolean;
}

/**
 * Sable's "eyes": the camera lifecycle + peripheral-vision loop, governed by the
 * five eyes modes. `off` is a TRUE hard-off — the webcam device is released, capture
 * stops, the vision models are unloaded, and frame buffers are cleared. No code path
 * touches the camera while off. A performance governor keeps vision from ever
 * starving the audio loop: under load it lowers the frame rate, never the reverse.
 */

export interface EyesState {
  mode: EyesMode;
  cameraActive: boolean;
  detail?: string;
}

const KEY = "sable:eyesMode";

export class EyesController {
  private mode: EyesMode;
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private vision = new VisionProvider();
  private foveal = new FovealVision();
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastEmit = new Map<VisionEventKind, number>();
  private fps = 0;
  private slowTicks = 0;
  private detail?: string;

  constructor(
    private controller: PerceptionController,
    private devices: DeviceManager,
    private onState: (s: EyesState) => void,
    private onDebug?: (line: string) => void,
  ) {
    this.mode = (localStorage.getItem(KEY) as EyesMode) || "off";
  }

  state(): EyesState {
    return { mode: this.mode, cameraActive: !!this.stream, detail: this.detail };
  }

  /** Change eyes mode. `off` releases the camera entirely (hard-off). */
  async setMode(mode: EyesMode): Promise<void> {
    this.mode = mode;
    try {
      localStorage.setItem(KEY, mode);
    } catch {
      /* best effort */
    }
    const cap = eyesCapabilities(mode);
    if (!cap.captureActive) {
      this.hardOff();
      this.emitState();
      return;
    }
    await this.ensureCamera(cap.frameRateHint);
    this.emitState();
  }

  /** TRUE hard-off: stop capture, release the device, unload vision, clear buffers. */
  private hardOff(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.stream?.getTracks().forEach((t) => t.stop()); // release the webcam device
    this.stream = null;
    if (this.video) {
      this.video.srcObject = null;
      this.video = null;
    }
    this.vision.close(); // unload models + clear in-memory frame state
    this.lastEmit.clear();
    this.fps = 0;
  }

  private async ensureCamera(frameRateHint: number): Promise<void> {
    if (!this.stream) {
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({ video: this.devices.cameraConstraints(640), audio: false });
      } catch (e) {
        this.detail = `camera: ${e instanceof Error ? e.message : String(e)}`;
        this.onDebug?.(`eyes: camera FAILED — ${this.detail}`);
        this.mode = "off";
        return;
      }
      this.video = document.createElement("video");
      this.video.muted = true;
      this.video.playsInline = true;
      this.video.srcObject = this.stream;
      await this.video.play().catch(() => {});
      const track = this.stream.getVideoTracks()[0];
      this.onDebug?.(`eyes: camera on — ${track?.label || "camera"} ${JSON.stringify(track?.getSettings?.().width ?? "")}`);
    }
    if (!this.vision.ready) await this.vision.load();
    this.onDebug?.(this.vision.ready ? "vision: face + gesture tracking ready" : `vision: models UNAVAILABLE — ${this.vision.detail ?? "unknown"}`);
    this.startLoop(frameRateHint);
  }

  private startLoop(frameRateHint: number): void {
    if (this.timer) clearInterval(this.timer);
    this.fps = Math.max(2, frameRateHint);
    const tick = () => {
      if (!this.video || !this.stream) return;
      const t0 = performance.now();
      let events;
      try {
        events = this.vision.process(this.video, t0);
      } catch {
        return;
      }
      const dt = performance.now() - t0;
      this.governor(dt);
      const now = Date.now();
      for (const ev of events) {
        // Debounce repeated cues so one nod isn't a dozen events.
        const last = this.lastEmit.get(ev.kind) ?? 0;
        if (now - last < 700) continue;
        this.lastEmit.set(ev.kind, now);
        this.controller.observeVisionEvent(ev.kind, ev.confidence);
      }
    };
    this.timer = setInterval(tick, Math.round(1000 / this.fps));
  }

  /**
   * Performance governor: if a frame takes too long (vision competing for the CPU),
   * step the frame rate down. Audio is always priority 1 — vision yields to it.
   */
  private governor(frameMs: number): void {
    const budget = 1000 / this.fps;
    if (frameMs > budget * 0.9) {
      this.slowTicks++;
      if (this.slowTicks >= 3 && this.fps > 2) {
        this.fps = Math.max(2, Math.floor(this.fps / 2));
        this.slowTicks = 0;
        this.detail = `low-power mode (${this.fps} fps)`;
        this.startLoop(this.fps);
        this.emitState();
      }
    } else {
      this.slowTicks = Math.max(0, this.slowTicks - 1);
    }
  }

  /**
   * Answer a visual question ("what am I holding", "read this"). Respects the eyes
   * mode: `off` declines (hard-off), `on_demand` briefly opens the camera, captures
   * the minimum, then releases. A poor frame asks for a clearer view instead of
   * guessing.
   */
  async look(kind: VisualQuestionKind): Promise<LookResult> {
    if (this.mode === "off") return { declined: true };
    const temporary = !this.stream; // on_demand: open just for this look
    try {
      if (temporary) {
        this.stream = await navigator.mediaDevices.getUserMedia({ video: this.devices.cameraConstraints(1280), audio: false });
        this.video = document.createElement("video");
        this.video.muted = true;
        this.video.playsInline = true;
        this.video.srcObject = this.stream;
        await this.video.play().catch(() => {});
        this.emitState();
        await new Promise((r) => setTimeout(r, 350)); // let exposure settle
      }
      const shot = this.capture();
      if (!shot) {
        this.onDebug?.("look: no frame from camera");
        return { ask: "I couldn't get a clear frame — try again?" };
      }
      this.onDebug?.(`look: frame brightness=${shot.brightness.toFixed(2)} sharpness=${shot.sharpness.toFixed(2)}`);
      const verdict = assessFrameQuality({ brightness: shot.brightness, sharpness: shot.sharpness, ageMs: 0 });
      if (!verdict.ok) {
        this.onDebug?.(`look: frame rejected (${verdict.reason})`);
        return { ask: verdict.ask };
      }
      if (!this.foveal.ready) {
        this.onDebug?.("look: loading vision-language model…");
        if (!(await this.foveal.load())) {
          this.onDebug?.(`look: VLM failed to load — ${this.foveal.detail ?? "unknown"}`);
          return { ask: "My detailed vision isn't loading right now — I couldn't look properly." };
        }
      }
      const answer = await this.foveal.answer(shot.canvas, kind);
      this.onDebug?.(`look: VLM answered ${answer.text ? `"${answer.text.slice(0, 60)}"` : "(empty)"}`);
      return { text: answer.text };
    } catch (e) {
      this.detail = `look failed: ${e instanceof Error ? e.message : String(e)}`;
      return { ask: "I couldn't focus my eyes on that just now." };
    } finally {
      if (temporary) {
        this.hardOff(); // release the camera again — on_demand doesn't stay active
        this.emitState();
      }
    }
  }

  /** Grab the current video frame to a canvas + cheap brightness/sharpness stats. */
  private capture(): { canvas: HTMLCanvasElement; brightness: number; sharpness: number } | null {
    if (!this.video || this.video.videoWidth === 0) return null;
    const w = Math.min(768, this.video.videoWidth);
    const h = Math.round((w / this.video.videoWidth) * this.video.videoHeight);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(this.video, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    // Sample luminance + a rough horizontal-gradient sharpness proxy.
    let lumSum = 0, gradSum = 0, count = 0;
    const step = 4 * 7; // sparse sample for speed
    let prev = 0;
    for (let i = 0; i < data.length; i += step) {
      const lum = (0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!) / 255;
      lumSum += lum;
      gradSum += Math.abs(lum - prev);
      prev = lum;
      count++;
    }
    return { canvas, brightness: lumSum / count, sharpness: Math.min(1, (gradSum / count) * 6) };
  }

  private emitState(): void {
    this.onState(this.state());
  }

  dispose(): void {
    this.hardOff();
    this.foveal.close();
  }
}
