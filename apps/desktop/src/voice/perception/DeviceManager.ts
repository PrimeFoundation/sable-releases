/**
 * Audio/camera device selection. The owner can pick which microphone, camera, and
 * audio output Sable uses; choices persist locally. It also watches for device
 * changes — e.g. unplugging a headset — and can auto-switch output to an external
 * device. That auto-switch is coded but DISABLED by default (there are no external
 * speakers yet); the owner enables it, or asks Sable to switch by voice.
 */

export interface DeviceLists {
  mics: MediaDeviceInfo[];
  cameras: MediaDeviceInfo[];
  outputs: MediaDeviceInfo[];
}

export interface DeviceSelection {
  micId: string; // "" = system default
  cameraId: string;
  outputId: string;
  /** Auto-switch output when the current one is unplugged. Default OFF. */
  autoSwitchOutput: boolean;
}

const KEY = "sable:devices";

function load(): DeviceSelection {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { micId: "", cameraId: "", outputId: "", autoSwitchOutput: false, ...(JSON.parse(raw) as Partial<DeviceSelection>) };
  } catch {
    /* defaults */
  }
  return { micId: "", cameraId: "", outputId: "", autoSwitchOutput: false };
}

export class DeviceManager {
  private sel: DeviceSelection = load();
  private onChange?: (lists: DeviceLists) => void;
  private listener = () => void this.refresh();

  selection(): DeviceSelection {
    return this.sel;
  }

  set(patch: Partial<DeviceSelection>): DeviceSelection {
    this.sel = { ...this.sel, ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.sel));
    } catch {
      /* best effort */
    }
    return this.sel;
  }

  /** Enumerate devices (labels appear only after mic/camera permission is granted). */
  async enumerate(): Promise<DeviceLists> {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
      return { mics: [], cameras: [], outputs: [] };
    }
    const all = await navigator.mediaDevices.enumerateDevices();
    return {
      mics: all.filter((d) => d.kind === "audioinput"),
      cameras: all.filter((d) => d.kind === "videoinput"),
      outputs: all.filter((d) => d.kind === "audiooutput"),
    };
  }

  /** getUserMedia audio constraints honoring the selected mic. */
  micConstraints(): MediaTrackConstraints {
    const base: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    if (this.sel.micId) base.deviceId = { exact: this.sel.micId };
    return base;
  }

  /** getUserMedia video constraints honoring the selected camera + a resolution cap. */
  cameraConstraints(maxWidth = 640): MediaTrackConstraints {
    const base: MediaTrackConstraints = { width: { ideal: maxWidth }, frameRate: { ideal: 15 } };
    if (this.sel.cameraId) base.deviceId = { exact: this.sel.cameraId };
    return base;
  }

  /** Route an audio element's playback to the selected output device (if any). */
  async applyOutput(el: HTMLAudioElement): Promise<void> {
    const id = this.sel.outputId;
    const withSink = el as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
    if (id && typeof withSink.setSinkId === "function") {
      try {
        await withSink.setSinkId(id);
      } catch {
        /* device may be gone — fall back to default silently */
      }
    }
  }

  /**
   * Start watching for device changes. When the selected output disappears (e.g. a
   * headset is unplugged) AND auto-switch is enabled, pick a remaining external
   * output. Inert while auto-switch is off.
   */
  watch(onChange?: (lists: DeviceLists) => void): void {
    this.onChange = onChange;
    navigator.mediaDevices?.addEventListener?.("devicechange", this.listener);
  }

  private async refresh(): Promise<void> {
    const lists = await this.enumerate();
    // Headset-removal handling (disabled unless the owner opted in).
    if (this.sel.autoSwitchOutput && this.sel.outputId) {
      const stillThere = lists.outputs.some((o) => o.deviceId === this.sel.outputId);
      if (!stillThere) {
        const external = lists.outputs.find((o) => o.deviceId !== "default") ?? lists.outputs[0];
        if (external) this.set({ outputId: external.deviceId });
      }
    }
    this.onChange?.(lists);
  }

  stop(): void {
    navigator.mediaDevices?.removeEventListener?.("devicechange", this.listener);
  }
}
