import { eyesCapabilities, type EyesMode, type VisionEventKind } from "@sable/core";
import { VisionProvider } from "./VisionProvider";
import type { DeviceManager } from "./DeviceManager";
import type { PerceptionController } from "./controller";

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
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastEmit = new Map<VisionEventKind, number>();
  private fps = 0;
  private slowTicks = 0;
  private detail?: string;

  constructor(
    private controller: PerceptionController,
    private devices: DeviceManager,
    private onState: (s: EyesState) => void,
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
        this.mode = "off";
        return;
      }
      this.video = document.createElement("video");
      this.video.muted = true;
      this.video.playsInline = true;
      this.video.srcObject = this.stream;
      await this.video.play().catch(() => {});
    }
    if (!this.vision.ready) await this.vision.load();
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

  private emitState(): void {
    this.onState(this.state());
  }

  dispose(): void {
    this.hardOff();
  }
}
