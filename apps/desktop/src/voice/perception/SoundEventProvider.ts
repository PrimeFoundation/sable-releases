import type { NonverbalKind } from "@sable/core";

/**
 * Local nonverbal sound-event classification (sneeze/cough/laugh/…) via MediaPipe's
 * Audio Classifier (YAMNet). Runs entirely on-device from bundled wasm + model — no
 * cloud. Behind an interface so it can be swapped. If the assets aren't present it
 * degrades gracefully to "unavailable" and turn-taking continues on speech alone.
 */

export interface SoundEvent {
  kind: NonverbalKind | null; // null = not a recognized human nonverbal event
  /** Raw environmental? true means "clearly a non-human sound" (keyboard, pet, …). */
  environmental: boolean;
  confidence: number;
  label: string;
}

export interface SoundEventProvider {
  load(): Promise<void>;
  readonly ready: boolean;
  /** Classify a mono 16 kHz frame window. Returns the best human-nonverbal guess. */
  classify(frame: Float32Array, sampleRate: number): SoundEvent | null;
  close(): void;
}

// AudioSet display-name → our nonverbal taxonomy. Only high-value human events map;
// everything else is treated as environmental (ignored by the attention scorer).
const HUMAN: Array<[RegExp, NonverbalKind]> = [
  [/sneeze/i, "sneeze"],
  [/cough/i, "cough"],
  [/laugh|giggl|chuckl|chortle|snicker/i, "laugh"],
  [/\bsigh\b/i, "sigh"],
  [/yawn/i, "yawn"],
  [/throat/i, "throat_clear"],
  [/hiccup|hiccough/i, "hiccup"],
  [/crying|sobbing|wail|moan|groan|whimper/i, "distress"],
];
// Clearly non-human sounds we explicitly consider environmental (for logging/debug).
const ENVIRONMENTAL = /typing|keyboard|keys|mouse click|door|tap|knock|cutlery|dishes|animal|dog|cat|bird|music|singing|television|vehicle|fan|air condition|silence|white noise|static|clock|tick/i;

type MpAudioClassifier = {
  classify(frame: Float32Array, sampleRate: number): Array<{
    classifications: Array<{ categories: Array<{ categoryName: string; score: number }> }>;
  }>;
  close(): void;
};

export class MediapipeSoundEvents implements SoundEventProvider {
  ready = false;
  private clf: MpAudioClassifier | null = null;

  async load(): Promise<void> {
    try {
      const { AudioClassifier, FilesetResolver } = await import("@mediapipe/tasks-audio");
      // Bundled locally under public/mediapipe-audio (copied to dist verbatim), so
      // nothing is fetched from a CDN — satisfies the strict CSP and stays offline.
      const base = new URL("./mediapipe-audio/", document.baseURI).href;
      const fileset = await FilesetResolver.forAudioTasks(base);
      this.clf = (await AudioClassifier.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: `${base}yamnet.tflite` },
        maxResults: 5,
        scoreThreshold: 0.2,
      })) as unknown as MpAudioClassifier;
      this.ready = true;
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn("[perception] sound-event classifier unavailable:", e);
      this.ready = false;
    }
  }

  classify(frame: Float32Array, sampleRate: number): SoundEvent | null {
    if (!this.ready || !this.clf) return null;
    let result;
    try {
      result = this.clf.classify(frame, sampleRate);
    } catch {
      return null;
    }
    const cats = result?.[0]?.classifications?.[0]?.categories;
    if (!cats || cats.length === 0) return null;
    // Find the top category that maps to a human nonverbal event.
    for (const c of cats) {
      const name = c.categoryName ?? "";
      const hit = HUMAN.find(([re]) => re.test(name));
      if (hit) return { kind: hit[1], environmental: false, confidence: c.score, label: name };
    }
    const top = cats[0]!;
    return { kind: null, environmental: ENVIRONMENTAL.test(top.categoryName ?? ""), confidence: top.score, label: top.categoryName ?? "" };
  }

  close(): void {
    try {
      this.clf?.close();
    } catch {
      /* ignore */
    }
    this.clf = null;
    this.ready = false;
  }
}
