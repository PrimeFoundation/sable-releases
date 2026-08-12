import type { VisionEventKind } from "@sable/core";

/**
 * Local peripheral vision via MediaPipe Tasks (FaceLandmarker + GestureRecognizer),
 * running entirely on-device from bundled wasm + models. It derives lightweight CUES
 * — presence, attention, nod/shake, raised hand, stop/thumbs-up gestures — never
 * identity, emotion, age, or biometrics. Frames are processed and discarded; nothing
 * is retained. Behind an interface so it can be swapped or upgraded later.
 */

export interface DerivedVisionEvent {
  kind: VisionEventKind;
  confidence: number;
}

type Landmark = { x: number; y: number; z: number };
type FaceLm = {
  detectForVideo(v: HTMLVideoElement, ts: number): { faceLandmarks: Landmark[][] };
  close(): void;
};
type GestureRec = {
  recognizeForVideo(v: HTMLVideoElement, ts: number): {
    gestures: Array<Array<{ categoryName: string; score: number }>>;
    landmarks: Landmark[][];
  };
  close(): void;
};

export class VisionProvider {
  ready = false;
  detail?: string;
  private face: FaceLm | null = null;
  private gesture: GestureRec | null = null;
  // Short histories for oscillation (nod = vertical, shake = horizontal) detection.
  private noseX: number[] = [];
  private noseY: number[] = [];

  async load(): Promise<void> {
    try {
      const vision = await import("@mediapipe/tasks-vision");
      const base = new URL("./mediapipe-vision/", document.baseURI).href;
      const fileset = await vision.FilesetResolver.forVisionTasks(base);
      this.face = (await vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: `${base}face_landmarker.task`, delegate: "CPU" },
        runningMode: "VIDEO",
        numFaces: 2, // enough to notice "multiple people", not to identify anyone
      })) as unknown as FaceLm;
      this.gesture = (await vision.GestureRecognizer.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: `${base}gesture_recognizer.task`, delegate: "CPU" },
        runningMode: "VIDEO",
        numHands: 2,
      })) as unknown as GestureRec;
      this.ready = true;
      this.detail = undefined;
    } catch (e) {
      this.detail = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
      // eslint-disable-next-line no-console
      console.warn("[perception] vision unavailable:", e);
      this.ready = false;
    }
  }

  /** Process one video frame → derived cues. Returns [] if nothing notable. */
  process(video: HTMLVideoElement, tsMs: number): DerivedVisionEvent[] {
    if (!this.ready || !this.face || !this.gesture) return [];
    const out: DerivedVisionEvent[] = [];
    let faces: Landmark[][] = [];
    try {
      faces = this.face.detectForVideo(video, tsMs).faceLandmarks ?? [];
    } catch {
      /* transient */
    }

    if (faces.length === 0) {
      out.push({ kind: "user_absent", confidence: 0.6 });
      this.noseX = [];
      this.noseY = [];
    } else {
      out.push({ kind: "face_visible", confidence: 0.8 });
      if (faces.length > 1) out.push({ kind: "multiple_people", confidence: 0.7 });
      const nose = faces[0]![1]; // landmark 1 ≈ nose tip
      if (nose) {
        // Attention: nose near horizontal center ≈ looking toward the camera.
        out.push({ kind: Math.abs(nose.x - 0.5) < 0.12 ? "looking_toward" : "looking_away", confidence: 0.55 });
        this.track(this.noseX, nose.x);
        this.track(this.noseY, nose.y);
        if (this.oscillates(this.noseX)) out.push({ kind: "head_shake", confidence: 0.65 });
        else if (this.oscillates(this.noseY)) out.push({ kind: "head_nod", confidence: 0.65 });
      }
    }

    // Gestures + raised hand from the gesture recognizer.
    try {
      const g = this.gesture.recognizeForVideo(video, tsMs);
      const top = g.gestures?.[0]?.[0];
      if (top && top.score > 0.5) {
        if (/open_palm/i.test(top.categoryName)) out.push({ kind: "stop_gesture", confidence: top.score });
        else if (/thumb_up/i.test(top.categoryName)) out.push({ kind: "thumbs_up", confidence: top.score });
      }
      // Hand raised: a detected hand whose wrist sits in the upper part of the frame.
      const wrist = g.landmarks?.[0]?.[0];
      if (wrist && wrist.y < 0.4) out.push({ kind: "hand_raised", confidence: 0.6 });
    } catch {
      /* transient */
    }
    return out;
  }

  private track(buf: number[], x: number): void {
    buf.push(x);
    if (buf.length > 12) buf.shift(); // ~1s at ~10fps
  }

  /** Crude oscillation test: enough range AND at least two direction reversals. */
  private oscillates(buf: number[]): boolean {
    if (buf.length < 8) return false;
    const range = Math.max(...buf) - Math.min(...buf);
    if (range < 0.06) return false;
    let reversals = 0;
    for (let i = 2; i < buf.length; i++) {
      const a = buf[i]! - buf[i - 1]!;
      const b = buf[i - 1]! - buf[i - 2]!;
      if (a !== 0 && b !== 0 && Math.sign(a) !== Math.sign(b)) reversals++;
    }
    return reversals >= 2;
  }

  close(): void {
    try {
      this.face?.close();
      this.gesture?.close();
    } catch {
      /* ignore */
    }
    this.face = null;
    this.gesture = null;
    this.ready = false;
    this.noseX = [];
    this.noseY = [];
  }
}
