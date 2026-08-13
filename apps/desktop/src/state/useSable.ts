import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ActiveProfileInfo,
  Conversation,
  IdentitySummary,
  InitializeInput,
  MemoryEntry,
  Message,
  PermissionRequest,
  Profile,
  MetricsSnapshot,
  ProviderId,
  SableEvent,
  SentinelStatus,
  SystemStatus,
  Task,
  ScheduledTask,
  ResearchMission,
  ResearchReport,
  ImprovementProposal,
  Contradiction,
  Understanding,
  Hypothesis,
  Insight,
  Focus,
  SelfEvent,
} from "@sable/core";

export interface MindState {
  focus?: Focus;
  understandings: Understanding[];
  hypotheses: Hypothesis[];
  insights: Insight[];
  /** Ids of claims the owner has graduated to trusted/integrated belief. */
  trustedClaimIds: string[];
  /** Aeon's own record of his growth — milestones, learnings, reflections. */
  history: SelfEvent[];
}

export type PendingPermission = PermissionRequest & { resolve: (granted: boolean) => void };

/** A protected self-modification awaiting the owner's approval (from main). */
export interface PendingSelfMod {
  id: number;
  permission: string;
  reason: string;
}

export interface Toast {
  id: number;
  message: string;
  tone: "info" | "good" | "warn";
}

/** Map a notable event to a toast, or null to stay quiet. Keeps the noise low. */
function toastFor(type: string, payload: Record<string, unknown>): { message: string; tone: Toast["tone"] } | null {
  const s = (k: string) => (typeof payload[k] === "string" ? (payload[k] as string) : undefined);
  switch (type) {
    case "SENTINEL_ISSUE":
      return { message: `Self-check found a problem: ${s("check") ?? "a check"} failing`, tone: "warn" };
    case "AUTO_REPAIR_DONE": {
      const st = s("status");
      if (st === "deployed") return { message: `Auto-repair shipped a fix for ${s("check") ?? "a regression"}`, tone: "good" };
      return null;
    }
    case "DEPLOY_APPLIED":
      return { message: "A validated change was deployed", tone: "good" };
    case "DEPLOY_ROLLED_BACK":
      return { message: "A deploy failed validation and was rolled back", tone: "warn" };
    case "NOTIFICATION": {
      const msg = s("message");
      if (!msg) return null;
      return { message: msg, tone: (s("tone") as Toast["tone"]) ?? "info" };
    }
    // Aeon's research is NOT toasted — all of it stays in the Research tab, never on-screen.
    default:
      return null;
  }
}

/** One entry in the self-modification audit trail (from the main process). */
export interface SelfModEvent {
  type: string;
  payload: Record<string, unknown>;
  at: number;
}
import { sable, nativeInfo } from "../bridge/sable";
import { speak, stopSpeaking, pauseSpeaking, resumeSpeaking, isTTSAvailable, queueAside, setAudioOutput, type Conversation as VoiceLoop } from "../voice/speech";
import { loadProfiles, saveProfile, type Persona, type VoiceProfile } from "../voice/profiles";
import { PerceptionController } from "../voice/perception/controller";
import { DeviceManager, type DeviceLists } from "../voice/perception/DeviceManager";
import { EyesController, type EyesState } from "../voice/perception/EyesController";
import { DEFAULT_PERCEPTION_CONFIG, detectVisualQuestion, type PerceptionConfig, type EyesMode } from "@sable/core";
import { refreshPiperStatus, type PiperStatus } from "../voice/piper";
import { startWhisperConversation, isWhisperSupported, type STTStatus } from "../voice/whisper";

export interface ActivityItem {
  id: number;
  type: SableEvent["type"];
  time: number;
  label: string;
}

export type TerminalLevel = "info" | "success" | "warn" | "error";
export interface TerminalLine {
  id: number;
  time: number;
  type: string; // event type, or a synthetic channel like "VOICE"
  level: TerminalLevel;
  detail: string;
}

/** Severity of a raw event, for colorizing the developer terminal. */
function terminalLevel(type: SableEvent["type"]): TerminalLevel {
  if (type === "ERROR" || type === "TOOL_FAILED" || type === "SENTINEL_ISSUE" || type === "DEPLOY_ROLLED_BACK" || type === "SELF_MOD_REVERTED")
    return "error";
  if (type === "PERMISSION_REQUESTED" || type === "DEPLOY_REJECTED" || type === "SELF_MOD_REJECTED")
    return "warn";
  if (type === "TOOL_COMPLETED" || type === "MODEL_RESPONSE" || type === "DEPLOY_APPLIED" || type === "AUTO_REPAIR_DONE")
    return "success";
  return "info";
}

/** Compact one event's payload into a single terminal line (bounded length). */
function terminalDetail(e: SableEvent): string {
  const p = e.payload as Record<string, unknown> | undefined;
  if (!p || typeof p !== "object") return "";
  try {
    const parts = Object.entries(p)
      .filter(([, v]) => v != null && typeof v !== "object")
      .map(([k, v]) => `${k}=${String(v)}`);
    const s = parts.join(" ");
    return s.length > 240 ? s.slice(0, 240) + "…" : s;
  } catch {
    return "";
  }
}

let terminalCounter = 0;

export interface NativeInfo {
  appVersion: string;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
  arch: string;
}

let activityCounter = 0;

export function useSable() {
  const [ready, setReady] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  // Flushed = hidden from the visible Chats library (non-destructive: the underlying
  // conversation, its knowledge, research, and memory are all preserved).
  const [flushedIds, setFlushedIds] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem("sable:flushedChats") || "[]") as string[]);
    } catch {
      return new Set();
    }
  });
  const persistFlushed = (s: Set<string>) => {
    try {
      localStorage.setItem("sable:flushedChats", JSON.stringify([...s]));
    } catch {
      /* best effort */
    }
  };
  const flushChats = useCallback(
    (scope: { olderThanDays?: number } = {}) => {
      setFlushedIds((prev) => {
        const next = new Set(prev);
        const cutoff = scope.olderThanDays ? Date.now() - scope.olderThanDays * 86_400_000 : Infinity;
        for (const c of conversations) {
          if (scope.olderThanDays === undefined || c.updatedAt < cutoff) next.add(c.id);
        }
        persistFlushed(next);
        return next;
      });
    },
    [conversations],
  );
  const restoreChat = useCallback((id: string) => {
    setFlushedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      persistFlushed(next);
      return next;
    });
  }, []);
  const restoreAllChats = useCallback(() => {
    setFlushedIds(() => {
      persistFlushed(new Set());
      return new Set();
    });
  }, []);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [terminalLog, setTerminalLog] = useState<TerminalLine[]>([]);
  const clearTerminal = useCallback(() => setTerminalLog([]), []);
  // Notifications = the genuinely user-relevant subset of activity (task completion,
  // approvals, errors, deploys). Research activity is deliberately EXCLUDED by default.
  const [notifSeenAt, setNotifSeenAt] = useState<number>(() => Number(localStorage.getItem("sable:notifSeenAt")) || 0);
  const markNotificationsSeen = useCallback(() => {
    const now = Date.now();
    setNotifSeenAt(now);
    try {
      localStorage.setItem("sable:notifSeenAt", String(now));
    } catch {
      /* ignore */
    }
  }, []);
  // Push a synthetic terminal line (e.g. voice-pipeline diagnostics that don't
  // pass through the core event bus).
  const pushTerminal = useCallback((level: TerminalLevel, type: string, detail: string) => {
    setTerminalLog((prev) => [...prev, { id: ++terminalCounter, time: Date.now(), type, level, detail }].slice(-600));
  }, []);
  const [sending, setSending] = useState(false);
  const [streaming, setStreaming] = useState<{ messageId: string; content: string } | null>(null);
  const [memories, setMemories] = useState<MemoryEntry[]>([]);
  const [native, setNative] = useState<NativeInfo | undefined>();
  const tools = useMemo(() => sable.listTools(), []);
  const agents = useMemo(() => sable.listAgents(), []);
  const skills = useMemo(() => sable.listSkills(), []);
  const autonomy = useMemo(() => sable.getConfig().autonomy, []);
  const [ownerName, setOwnerName] = useState("Operator");
  const [initialized, setInitialized] = useState<boolean | null>(null);
  const [identity, setIdentity] = useState<IdentitySummary | null>(null);
  const [pendingPermission, setPendingPermission] = useState<PendingPermission | null>(null);
  const [pendingSelfMod, setPendingSelfMod] = useState<PendingSelfMod | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastCounter = useRef(0);
  const dismissToast = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const [selfModLog, setSelfModLog] = useState<SelfModEvent[]>([]);
  const [selfModEnabled, setSelfModEnabled] = useState<boolean | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [scheduledTasks, setScheduledTasks] = useState<ScheduledTask[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [activeProfile, setActiveProfile] = useState<ActiveProfileInfo | null>(null);
  const [publicBio, setPublicBioState] = useState("");
  // Voice is on by default (JARVIS-style); the owner can deactivate and it sticks.
  const [voiceMode, setVoiceMode] = useState(() => localStorage.getItem("sable:voice") !== "0");
  const [speaking, setSpeaking] = useState(false);
  const voiceRef = useRef(voiceMode);
  voiceRef.current = voiceMode;
  // Wake-word mode: only act on utterances addressed to "Sable". Off by default.
  const [wakeWord, setWakeWordState] = useState(() => localStorage.getItem("sable:wakeword") === "1");
  const wakeWordRef = useRef(wakeWord);
  wakeWordRef.current = wakeWord;
  const setWakeWord = useCallback((on: boolean) => {
    setWakeWordState(on);
    try {
      localStorage.setItem("sable:wakeword", on ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, []);
  const speakingRef = useRef(speaking);
  speakingRef.current = speaking;
  const convRef = useRef<VoiceLoop | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<STTStatus>("idle");
  const [voiceError, setVoiceError] = useState<string>("");
  const ttsAvailable = useMemo(() => isTTSAvailable(), []);
  const sttAvailable = useMemo(() => isWhisperSupported(), []);
  // Which voice engine is active: the local neural (Piper) once installed, else
  // the browser fallback. Fetched from the main process on mount.
  const [voiceEngine, setVoiceEngine] = useState<PiperStatus | null>(null);
  useEffect(() => {
    void refreshPiperStatus().then(setVoiceEngine);
  }, []);
  // Per-persona voice profiles (Sable + Aeon), persisted. Each picks a neural engine
  // voice + pace; threaded into every spoken reply so each mind keeps its own voice.
  const [voiceProfiles, setVoiceProfiles] = useState<Record<Persona, VoiceProfile>>(() => loadProfiles());
  const voiceProfilesRef = useRef(voiceProfiles);
  voiceProfilesRef.current = voiceProfiles;
  const setVoiceProfile = useCallback((persona: Persona, patch: Partial<VoiceProfile>) => {
    setVoiceProfiles((prev) => {
      const next = { ...prev, [persona]: { ...prev[persona], ...patch } };
      saveProfile(persona, next[persona]);
      return next;
    });
  }, []);

  // Audition a voice on demand. Calls the neural engine DIRECTLY (not via the speak()
  // fallback chain) and reports the outcome, so the settings UI shows the truth:
  // which engine rendered, or why it didn't.
  const [voiceDiag, setVoiceDiag] = useState("");
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewVoice = useCallback((persona: Persona = "sable", text?: string) => {
    const profile = voiceProfilesRef.current[persona];
    const who = persona === "aeon" ? "Aeon" : "Sable";
    const sample = text ?? (persona === "aeon"
      ? "I'm Aeon. I study, I verify, and I keep the knowledge straight so Sable can act."
      : "Hello. I'm Sable — this is how I sound with this voice.");
    const tts = window.sableNative?.tts;
    if (!tts) {
      setVoiceDiag("No voice bridge found (window.sableNative.tts missing). Fully quit and reopen Sable.");
      return;
    }
    stopSpeaking();
    previewAudioRef.current?.pause();
    setVoiceDiag(`Synthesizing ${who} · ${profile.voice}…`);
    void tts
      .synthesize(sample, { voice: profile.voice, speed: profile.speed })
      .then((res) => {
        if (!res.ok || !res.wav) {
          setVoiceDiag(`Voice failed: ${res.error ?? "unknown error"}`);
          return;
        }
        try {
          const bin = atob(res.wav);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const url = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
          const el = new Audio(url);
          previewAudioRef.current = el;
          el.onended = () => URL.revokeObjectURL(url);
          void el.play().catch((e) => setVoiceDiag(`Rendered ${Math.round(bin.length / 1024)}KB but playback was blocked: ${e?.message ?? e}`));
          setVoiceDiag(`✓ ${res.engine ?? "neural"}${res.fellBack ? " (fallback)" : ""} · ${who} · ${profile.voice} · ${Math.round(bin.length / 1024)}KB`);
        } catch (e) {
          setVoiceDiag(`Playback error: ${e instanceof Error ? e.message : String(e)}`);
        }
      })
      .catch((e) => setVoiceDiag(`Synthesis call failed: ${e instanceof Error ? e.message : String(e)}`));
  }, []);

  // --- Perception (socially-intelligent turn-taking) ---
  const [perceptionConfig, setPerceptionConfigState] = useState<PerceptionConfig>(() => {
    try {
      const raw = localStorage.getItem("sable:perception");
      if (raw) return { ...DEFAULT_PERCEPTION_CONFIG, ...(JSON.parse(raw) as Partial<PerceptionConfig>) };
    } catch {
      /* defaults */
    }
    return DEFAULT_PERCEPTION_CONFIG;
  });
  const perceptionRef = useRef<PerceptionController | null>(null);
  if (!perceptionRef.current) {
    perceptionRef.current = new PerceptionController(
      {
        // A social aside ("Bless you.") slips in at the next clause boundary.
        onAside: (text) => {
          queueAside(text);
          pushTerminal("info", "VOICE", `aside: ${text}`);
        },
        isSpeaking: () => speakingRef.current,
        // A raised hand: pause at the boundary and offer the floor; resume if the
        // owner doesn't actually speak within a short window (pause-then-confirm).
        onOfferFloor: () => {
          if (!speakingRef.current) return;
          pauseSpeaking();
          pushTerminal("info", "PERCEIVE", "raised hand — offering the floor");
          setTimeout(() => {
            if (speakingRef.current) resumeSpeaking();
          }, 3500);
        },
        onDebug: (line) => pushTerminal("info", "PERCEIVE", line),
      },
      perceptionConfig,
    );
  }
  const setPerceptionConfig = useCallback((patch: Partial<PerceptionConfig>) => {
    setPerceptionConfigState((prev) => {
      const next = { ...prev, ...patch };
      perceptionRef.current?.setConfig(next);
      try {
        localStorage.setItem("sable:perception", JSON.stringify(next));
      } catch {
        /* best effort */
      }
      return next;
    });
  }, []);
  // Load the local sound-event classifier (YAMNet) once, lazily.
  useEffect(() => {
    void perceptionRef.current?.loadSoundEvents();
  }, []);

  // --- Devices (mic / camera / output) + eyes (camera) ---
  const deviceManagerRef = useRef<DeviceManager | null>(null);
  if (!deviceManagerRef.current) {
    deviceManagerRef.current = new DeviceManager();
    setAudioOutput(deviceManagerRef.current.selection().outputId);
  }
  const [deviceLists, setDeviceLists] = useState<DeviceLists>({ mics: [], cameras: [], outputs: [] });
  const [deviceSel, setDeviceSel] = useState(() => deviceManagerRef.current!.selection());
  const [eyesState, setEyesState] = useState<EyesState>({ mode: "off", cameraActive: false });
  const eyesRef = useRef<EyesController | null>(null);
  if (!eyesRef.current) {
    eyesRef.current = new EyesController(perceptionRef.current!, deviceManagerRef.current, setEyesState, (line) => pushTerminal("info", "EYES", line));
  }
  useEffect(() => {
    const dm = deviceManagerRef.current!;
    void dm.enumerate().then(setDeviceLists);
    dm.watch((lists) => {
      setDeviceLists(lists);
      setDeviceSel(dm.selection()); // auto-switch may have changed the output
      setAudioOutput(dm.selection().outputId);
    });
    return () => dm.stop();
  }, []);
  const setDevice = useCallback((patch: Partial<ReturnType<DeviceManager["selection"]>>) => {
    const dm = deviceManagerRef.current!;
    const next = dm.set(patch);
    setDeviceSel(next);
    if (patch.outputId !== undefined) setAudioOutput(next.outputId);
    // A mic/camera change re-applies on the next capture start; nudge the user.
    if (patch.micId !== undefined) pushTerminal("info", "VOICE", "microphone changed — restart voice to apply");
  }, []);
  const setEyesMode = useCallback((mode: EyesMode) => {
    void eyesRef.current?.setMode(mode);
  }, []);
  useEffect(() => () => eyesRef.current?.dispose(), []);
  // Immediate hard-off hotkey (Ctrl/Cmd+Shift+E) — kill the camera from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === "E" || e.key === "e")) {
        e.preventDefault();
        void eyesRef.current?.setMode("off");
        pushTerminal("warn", "PERCEIVE", "eyes hard-off (hotkey)");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Track the owner's first name for Sable's spoken greeting (avoids stale closure).
  const greetNameRef = useRef("Operator");
  greetNameRef.current = activeProfile?.displayName?.split(/\s+/)[0] || ownerName;

  const toggleVoice = useCallback(() => {
    setVoiceMode((prev) => {
      const next = !prev;
      localStorage.setItem("sable:voice", next ? "1" : "0");
      if (!next) {
        stopSpeaking();
        setSpeaking(false);
      } else {
        // Sable greets the owner aloud when voice comes on — the greeting lives in
        // her voice, not a banner on screen.
        const h = new Date().getHours();
        const part = h < 12 ? "morning" : h < 18 ? "afternoon" : "evening";
        setSpeaking(true);
        speak(`Good ${part}, ${greetNameRef.current}.`, {
          ...voiceProfilesRef.current.sable,
          onEnd: () => setSpeaking(false),
        });
      }
      return next;
    });
  }, []);
  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = activeId;

  const [health, setHealth] = useState(() => sable.healthSnapshot());
  const refreshStatus = useCallback(async () => {
    setStatus(await sable.systemStatus());
    setHealth(sable.healthSnapshot());
  }, []);
  // Software/version + update foundation (all inert by default). versionInfo is
  // the code+data version pair; update is the read-only shell status.
  const [software, setSoftware] = useState<{
    app: string;
    schema: number;
    dataAheadOfApp: boolean;
    update?: Record<string, unknown>;
  }>({ app: "", schema: 0, dataAheadOfApp: false });

  const refreshSoftware = useCallback(async () => {
    const v = sable.versionInfo();
    const update = await window.sableNative?.updateStatus?.();
    setSoftware({ app: v.app, schema: v.schema, dataAheadOfApp: v.dataAheadOfApp, update });
  }, []);

  // Manual, read-only update check. Inert unless the owner has enabled updates and
  // a signed feed is configured; otherwise it simply reports "disabled".
  const checkUpdates = useCallback(async () => {
    const status = await window.sableNative?.checkForUpdates?.();
    if (status) setSoftware((s) => ({ ...s, update: status }));
    return status;
  }, []);

  const exportDiagnostics = useCallback(async () => {
    const shell = (await window.sableNative?.diagnostics?.()) ?? {};
    const data = { generatedAt: new Date().toISOString(), shell, version: sable.versionInfo(), core: sable.healthSnapshot() };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sable-diagnostics-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, []);

  const refreshMemories = useCallback(async () => {
    setMemories(await sable.listMemories());
  }, []);

  const refreshTasks = useCallback(() => {
    setTasks(sable.listTasks());
    setScheduledTasks(sable.listScheduled());
  }, []);
  const removeScheduled = useCallback((id: string) => {
    sable.removeScheduled(id);
    setScheduledTasks(sable.listScheduled());
  }, []);

  const refreshProfiles = useCallback(async () => {
    setProfiles(await sable.listProfiles());
    setActiveProfile(sable.getActiveProfile());
  }, []);

  const switchProfile = useCallback(
    async (id: string) => {
      const ok = await sable.switchProfile(id);
      if (ok) {
        await refreshProfiles();
        await refreshMemories();
        await refreshStatus();
      }
      return ok;
    },
    [refreshProfiles, refreshMemories, refreshStatus],
  );

  const createProfile = useCallback(
    async (displayName: string, guest: boolean) => {
      const p = await sable.createProfile(displayName, guest);
      await refreshProfiles();
      return p;
    },
    [refreshProfiles],
  );

  const removeProfile = useCallback(
    async (id: string) => {
      await sable.removeProfile(id);
      await refreshProfiles();
      await refreshMemories();
    },
    [refreshProfiles, refreshMemories],
  );

  const refreshIdentity = useCallback(async () => {
    const sum = await sable.identitySummary();
    setIdentity(sum);
    setInitialized(sum.initialized);
    if (sum.owner) setOwnerName((sum.owner.displayName || "Operator").split(/\s+/)[0] ?? "Operator");
    setPublicBioState(await sable.getPublicBio());
  }, []);

  const savePublicBio = useCallback(
    async (text: string) => {
      await sable.setPublicBio(text);
      setPublicBioState(await sable.getPublicBio());
    },
    [],
  );

  const completeInit = useCallback(
    async (input: InitializeInput) => {
      const res = await sable.initializeOwner(input);
      await refreshIdentity();
      return res.recoveryCode;
    },
    [refreshIdentity],
  );

  const verifyOwner = useCallback(
    async (credential: string) => {
      const ok = await sable.verifyOwner(credential);
      await refreshIdentity();
      return ok;
    },
    [refreshIdentity],
  );

  const lockOwner = useCallback(async () => {
    sable.lockOwner();
    await refreshIdentity();
  }, [refreshIdentity]);

  const recoverOwner = useCallback(
    async (recoveryCode: string, newCredential: string) => {
      const ok = await sable.recoverOwner(recoveryCode.trim(), newCredential);
      await refreshIdentity();
      return ok;
    },
    [refreshIdentity],
  );

  // Download an encrypted identity backup so ownership can be restored after a
  // wipe or on a new machine. The file carries NO plaintext secret.
  const backupIdentity = useCallback(async () => {
    const state = await sable.exportIdentity();
    if (!state) return false;
    const stamp = new Date().toISOString().slice(0, 10);
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sable-identity-backup-${stamp}.json`;
    a.click();
    URL.revokeObjectURL(url);
    return true;
  }, []);

  // Full data backup — identity + conversations + Aeon/long-term memory + prefs +
  // profiles + voice — in one versioned file. Encrypted key inside, no plaintext
  // secret (same guarantee as the identity backup).
  const backupAll = useCallback(async () => {
    const bundle = await sable.exportBackup();
    if (!bundle || bundle.keyCount === 0) return false;
    const stamp = new Date().toISOString().slice(0, 10);
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sable-full-backup-${stamp}.json`;
    a.click();
    URL.revokeObjectURL(url);
    return true;
  }, []);

  // Restore from a backup file (fresh install only). Routes automatically: a full
  // backup rehydrates everything (and reloads so all subsystems re-read the store);
  // an identity-only backup re-seats just the owner record. Either way the owner
  // must still verify with their credential afterward.
  const restoreIdentity = useCallback(
    async (raw: unknown) => {
      if (raw && typeof raw === "object" && (raw as { format?: string }).format === "sable-full-backup") {
        const res = await sable.importBackup(raw);
        if (!res.ok) return false;
        await refreshIdentity();
        // Aeon snapshot + memory only rehydrate on a fresh SableCore — reload shortly.
        setTimeout(() => window.location.reload(), 500);
        return true;
      }
      const ok = await sable.importIdentity(raw);
      await refreshIdentity();
      return ok;
    },
    [refreshIdentity],
  );

  const resolvePermission = useCallback((granted: boolean) => {
    setPendingPermission((p) => {
      p?.resolve(granted);
      return null;
    });
  }, []);

  // Register a permission broker that asks the owner before any escalated
  // capability (CREATE/MODIFY/EXECUTE/EXTERNAL_ACTION) runs — security before autonomy.
  useEffect(() => {
    sable.setPermissionBroker({
      request: (req) => new Promise<boolean>((resolve) => setPendingPermission({ ...req, resolve })),
    });
  }, []);

  // Surface protected self-modification approvals (from the main process) as an
  // in-app modal instead of a raw confirm dialog. The reply is sent back over IPC.
  const resolveSelfMod = useCallback((approved: boolean) => {
    setPendingSelfMod((p) => {
      if (p) void window.sableNative?.selfmod.respondApproval(p.id, approved);
      return null;
    });
  }, []);
  useEffect(() => {
    const off = window.sableNative?.selfmod.onApprovalRequest((req) => setPendingSelfMod(req));
    return () => off?.();
  }, []);

  // Self-modification audit trail + master-switch status (both from main).
  useEffect(() => {
    const sm = window.sableNative?.selfmod;
    if (!sm) return;
    void sm.isEnabled().then(setSelfModEnabled).catch(() => setSelfModEnabled(null));
    const off = sm.onEvent((e) => {
      const at = (e as { timestamp?: number }).timestamp ?? 0;
      setSelfModLog((prev) => [...prev.slice(-59), { type: e.type, payload: (e.payload ?? {}) as Record<string, unknown>, at }]);
      if (e.type === "SELF_MOD_ENABLED_CHANGED") {
        setSelfModEnabled(Boolean((e.payload as { enabled?: boolean })?.enabled));
      }
    });
    return () => off?.();
  }, []);

  const toggleSelfMod = useCallback(async (on: boolean) => {
    const v = await window.sableNative?.selfmod.setEnabled(on);
    setSelfModEnabled(Boolean(v));
  }, []);

  // The Sentinel: continuous self-monitoring. Poll its status for a live view.
  const [sentinelStatus, setSentinelStatus] = useState<SentinelStatus | null>(null);
  const [autoRepairEnabled, setAutoRepairEnabled] = useState(false);
  const sentinelAvailable = useMemo(() => sable.sentinelAvailable(), []);
  useEffect(() => {
    if (!sentinelAvailable) return;
    const poll = () => {
      setSentinelStatus(sable.sentinelStatus() ?? null);
      setAutoRepairEnabled(sable.isAutoRepairEnabled());
    };
    poll();
    const id = setInterval(poll, 2000);
    return () => clearInterval(id);
  }, [sentinelAvailable]);
  const toggleSentinel = useCallback((on: boolean) => {
    if (on) sable.startSentinel();
    else sable.stopSentinel();
    setSentinelStatus(sable.sentinelStatus() ?? null);
  }, []);
  const toggleAutoRepair = useCallback(async (on: boolean) => {
    await sable.setAutoRepair(on);
    setAutoRepairEnabled(sable.isAutoRepairEnabled());
  }, []);

  // Runtime metrics — polled for a live view.
  const [metrics, setMetrics] = useState<MetricsSnapshot | null>(null);
  useEffect(() => {
    const poll = () => setMetrics(sable.metricsSnapshot());
    poll();
    const id = setInterval(poll, 3000);
    return () => clearInterval(id);
  }, []);

  // Knowledge base (RAG): ingest/list/remove the user's documents.
  const [knowledgeAvailable, setKnowledgeAvailable] = useState(false);
  const [knowledgeDocs, setKnowledgeDocs] = useState<string[]>([]);
  const refreshKnowledge = useCallback(() => {
    setKnowledgeAvailable(sable.knowledgeAvailable());
    setKnowledgeDocs(sable.knowledgeDocs());
  }, []);
  const ingestDocument = useCallback(
    async (docId: string, text: string) => {
      const n = await sable.ingestDocument(docId, text, { source: docId });
      refreshKnowledge();
      return n;
    },
    [refreshKnowledge],
  );
  const removeDocument = useCallback(
    async (docId: string) => {
      await sable.removeDocument(docId);
      refreshKnowledge();
    },
    [refreshKnowledge],
  );

  // Aeon — the research intelligence (owner-only Research view). Availability is
  // refreshed AFTER init() constructs Aeon (not captured at mount, which is
  // before init runs), same as the knowledge base.
  const [researchAvailable, setResearchAvailable] = useState(false);
  const [researchOnline, setResearchOnline] = useState(false);
  const [researchMissions, setResearchMissions] = useState<ResearchMission[]>([]);
  const [researchReports, setResearchReports] = useState<ResearchReport[]>([]);
  const [vaultCounts, setVaultCounts] = useState<{ sources: number; claims: number; contradictions: number; links: number }>({ sources: 0, claims: 0, contradictions: 0, links: 0 });
  const [researchBusy, setResearchBusy] = useState(false);
  const [researchAutonomous, setResearchAutonomousState] = useState(false);
  const [researchStatus, setResearchStatus] = useState<{ enabled: boolean; pending: number; runsInWindow: number; maxPerWindow: number } | null>(null);
  const [activeResearch, setActiveResearch] = useState<{ missionId: string; question: string; stage: string; pct: number } | null>(null);
  const [researchProposals, setResearchProposals] = useState<ImprovementProposal[]>([]);
  const [researchFlow, setResearchFlow] = useState<{ id: number; question: string; text: string; time: number }[]>([]);
  const [researchContradictions, setResearchContradictions] = useState<Contradiction[]>([]);
  const [researchInterests, setResearchInterestsState] = useState<string[]>([]);
  const [researchGraph, setResearchGraph] = useState<{ nodes: { id: string; statement: string; epistemic: string; confidence: number; freshness?: string; evidence?: string; sources?: { title: string; url?: string; type?: string }[] }[]; edges: { from: string; to: string; kind: "related" | "corroborates" | "contradicts" }[] }>({ nodes: [], edges: [] });
  const [researchMind, setResearchMind] = useState<MindState>({ understandings: [], hypotheses: [], insights: [], trustedClaimIds: [], history: [] });
  const [revisionNotices, setRevisionNotices] = useState<{ id: string; kind: "claim" | "understanding"; statement: string; at: number }[]>([]);
  const setResearchInterests = useCallback(
    async (list: string[]) => {
      await sable.setResearchInterests(list);
      setResearchInterestsState(sable.listResearchInterests());
    },
    [],
  );
  const refreshResearch = useCallback(() => {
    setResearchAvailable(sable.researchAvailable());
    setResearchOnline(sable.researchOnline());
    setResearchMissions(sable.listResearchMissions());
    setResearchReports(sable.listResearchReports());
    setResearchProposals(sable.listResearchProposals());
    setResearchContradictions(sable.listResearchContradictions());
    setResearchInterestsState(sable.listResearchInterests());
    setResearchGraph(sable.researchGraph(40));
    setVaultCounts(sable.researchVaultCounts());
    // Aeon's inner life — his train of thought, understandings, conjectures, insights.
    setResearchMind({
      focus: sable.currentFocus(),
      understandings: sable.listUnderstandings(),
      hypotheses: sable.listHypotheses(),
      insights: sable.listInsights(),
      trustedClaimIds: sable.trustedKnowledge().map((c) => c.id),
      history: sable.selfHistory("aeon"),
    });
    setRevisionNotices(sable.pendingRevisionNotices());
    const st = sable.autonomousResearchStatus();
    setResearchAutonomousState(st?.enabled ?? false);
    setResearchStatus(st ? { enabled: st.enabled, pending: st.pending, runsInWindow: st.runsInWindow, maxPerWindow: st.maxPerWindow } : null);
  }, []);
  // refreshResearch is HEAVY (rebuilds the graph, scans every claim for trusted ones,
  // updates ~13 state slices → a full re-render of the Research view). Autonomous research
  // fires many RESEARCH_* events per second, so calling it per event janks the UI. Throttle
  // it: run at most once per 1.5s (leading edge, with a trailing catch-up) so bursts of
  // events collapse into one refresh instead of dozens.
  const lastResearchRefreshRef = useRef(0);
  const researchRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const throttledRefreshResearch = useCallback(() => {
    const MIN = 1500;
    const since = Date.now() - lastResearchRefreshRef.current;
    if (since >= MIN) {
      lastResearchRefreshRef.current = Date.now();
      refreshResearch();
    } else if (!researchRefreshTimerRef.current) {
      researchRefreshTimerRef.current = setTimeout(() => {
        researchRefreshTimerRef.current = undefined;
        lastResearchRefreshRef.current = Date.now();
        refreshResearch();
      }, MIN - since);
    }
  }, [refreshResearch]);
  const setResearchAutonomous = useCallback(
    async (on: boolean) => {
      await sable.setAutonomousResearch(on);
      refreshResearch();
    },
    [refreshResearch],
  );
  // Repair the knowledge graph — re-index stranded claims + rebuild all edges. Returns
  // the counts so the caller can report them.
  const repairKnowledgeGraph = useCallback(async () => {
    const r = await sable.repairKnowledgeGraph();
    refreshResearch();
    return r;
  }, [refreshResearch]);
  // Owner grants belief: graduate every claim behind an understanding to "trusted"
  // (or revoke it back to "validated"), then refresh so the badge updates.
  const promoteUnderstanding = useCallback(
    (id: string, trust: boolean) => {
      sable.promoteUnderstanding(id, trust ? "trusted" : "validated");
      refreshResearch();
    },
    [refreshResearch],
  );
  const dismissRevisionNotice = useCallback((id: string) => {
    sable.dismissRevisionNotice(id);
    setRevisionNotices(sable.pendingRevisionNotices());
  }, []);
  const dispatchResearch = useCallback(
    async (input: { objective: string; question: string; depth?: number }) => {
      setResearchBusy(true);
      try {
        const res = await sable.dispatchResearch(input);
        refreshResearch();
        return res.report;
      } finally {
        setResearchBusy(false);
      }
    },
    [refreshResearch],
  );
  // --- Discord bridge: forward allowlisted events to the notifier, and answer the
  // owner-gated slash commands from the core (which lives here in the renderer). ---
  useEffect(() => {
    const d = window.sableNative?.discord;
    if (!d) return;
    const ALLOW = new Set([
      "RESEARCH_COMPLETED", "SELF_MOD_APPLIED", "SELF_MOD_REVERTED", "DEPLOY_APPLIED",
      "DEPLOY_ROLLED_BACK", "SENTINEL_ISSUE", "AUTO_REPAIR_DONE", "ERROR",
    ]);
    const off = sable.events.onAny((e) => {
      if (ALLOW.has(e.type)) d.notify(e.type, (e.payload ?? {}) as Record<string, unknown>);
    });
    const offCmd = d.onCommand(async (command, arg) => {
      if (command === "status") {
        const s = await sable.systemStatus();
        const model = s.model.demo ? "Demo/Mock" : s.model.label ?? "—";
        return `**Sable** · ${s.core.state.toUpperCase()}\nModel: ${model}${s.model.model ? ` (${s.model.model})` : ""}\nMemory: ${s.memory.facts} learned · Tools: ${s.tools.registered} · Agents: ${s.agents.registered}\nUptime: ${Math.floor((s.system.uptimeMs ?? 0) / 60000)}m`;
      }
      if (command === "research") {
        const q = (arg || "").trim();
        if (!q) return "Give me something to research.";
        // Fire-and-forget — the RESEARCH_COMPLETED notification delivers the result.
        void dispatchResearch({ objective: q, question: q });
        return `🔎 Research dispatched: ${q}`;
      }
      return "Unknown command.";
    });
    return () => {
      off();
      offCmd();
    };
  }, [dispatchResearch]);

  const proposeImprovement = useCallback(
    async (capability: string) => {
      setResearchBusy(true);
      try {
        const p = await sable.proposeImprovement({ capability });
        refreshResearch();
        return p;
      } finally {
        setResearchBusy(false);
      }
    },
    [refreshResearch],
  );
  const setProposalStatus = useCallback(
    (id: string, status: "accepted" | "declined") => {
      sable.setProposalStatus(id, status);
      refreshResearch();
    },
    [refreshResearch],
  );

  const searchConversations = useCallback((query: string) => sable.searchConversations(query), []);

  const exportAllData = useCallback(async () => {
    const data = await sable.exportAllData();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sable-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, []);

  const refreshConversations = useCallback(async () => {
    setConversations(await sable.listConversations());
  }, []);

  const openConversation = useCallback(async (id: string) => {
    setActiveId(id);
    setMessages(await sable.getMessages(id));
  }, []);

  const newConversation = useCallback(async () => {
    const conv = await sable.createConversation();
    await refreshConversations();
    await openConversation(conv.id);
    return conv;
  }, [refreshConversations, openConversation]);

  // Leave the active conversation without creating a blank draft (return to Chats).
  const clearActiveConversation = useCallback(() => {
    setActiveId(null);
    setMessages([]);
    setStreaming(null);
  }, []);

  const deleteConversation = useCallback(
    async (id: string) => {
      await sable.deleteConversation(id);
      const list = await sable.listConversations();
      setConversations(list);
      if (activeIdRef.current === id) {
        // Don't spawn a blank draft — open the next chat, or return to the library.
        if (list[0]) await openConversation(list[0].id);
        else clearActiveConversation();
      }
    },
    [openConversation, clearActiveConversation],
  );

  // Vision: a screenshot staged to send with the next message.
  const [pendingImage, setPendingImage] = useState<boolean>(false);
  const pendingImagesRef = useRef<string[]>([]);
  const captureScreen = useCallback(async () => {
    const b64 = await window.sableNative?.captureScreen();
    if (b64) {
      pendingImagesRef.current = [b64];
      setPendingImage(true);
      return true;
    }
    return false;
  }, []);
  // Vision #9: grab a frame from the camera and stage it like a screenshot, so a
  // multimodal model can see it. Fully local — the frame goes only to the on-device model.
  const captureCamera = useCallback(async () => {
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 } });
      const video = document.createElement("video");
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      await new Promise((r) => setTimeout(r, 350)); // let auto-exposure settle
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth || 1280;
      canvas.height = video.videoHeight || 720;
      canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
      const b64 = canvas.toDataURL("image/png").split(",")[1];
      if (b64) {
        pendingImagesRef.current = [b64];
        setPendingImage(true);
        return true;
      }
      return false;
    } catch (e) {
      pushTerminal("error", "VISION", `camera failed: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    } finally {
      stream?.getTracks().forEach((t) => t.stop());
    }
  }, [pushTerminal]);
  const clearPendingImage = useCallback(() => {
    pendingImagesRef.current = [];
    setPendingImage(false);
  }, []);

  // Local spoken/typed commands handled by Sable directly (no model turn): audio
  // routing, eyes control, and reactivity. Returns a confirmation string, or null
  // if the text isn't one of these commands. The caller decides whether to SPEAK it
  // (spoken input) or SHOW it as text (typed input) — see #26.
  const handleLocalCommand = useCallback(async (text: string): Promise<string | null> => {
    const t = text.toLowerCase().replace(/[.!?]+$/g, "").trim();
    const said = (msg: string) => {
      pushTerminal("success", "VOICE", `command: ${msg}`);
      return msg;
    };
    // --- Audio output routing ---
    if (/\b(switch|change|use|route|move|send).*(external|speaker|headset|output|earbud|headphone)|external audio|to speakers?\b/.test(t)) {
      const lists = await deviceManagerRef.current!.enumerate();
      const want = /external|speaker/.test(t) ? /speaker|external/i : /headset|headphone|earbud/.test(t) ? /headset|headphone|earbud/i : null;
      const pick = (want && lists.outputs.find((o) => want.test(o.label))) || lists.outputs.find((o) => o.deviceId !== "default" && o.deviceId !== deviceSel.outputId);
      if (!pick) return said("I don't see that audio device connected right now.");
      setDevice({ outputId: pick.deviceId });
      return said(`Okay, switching audio to ${pick.label || "that device"}.`);
    }
    // --- Eyes control ---
    if (/\b(eyes?|camera)\b/.test(t) && /\b(off|closed?|stop|disable|dark)\b/.test(t)) {
      setEyesMode("off");
      return said("Eyes off.");
    }
    if (/only look when (i|you) ask|look only when|on demand/.test(t)) {
      setEyesMode("on_demand");
      return said("I'll only look when you ask.");
    }
    if (/\b(eyes?|camera)\b/.test(t) && /\b(on|open|enable|watch)\b/.test(t)) {
      setEyesMode("conversation");
      return said("Eyes on.");
    }
    // --- Reactivity / etiquette ---
    if (/less reactive|quieter|calm down|stop reacting/.test(t)) {
      setPerceptionConfig({ reactivity: "quiet" });
      return said("I'll be less reactive.");
    }
    if (/more reactive|more expressive|notice more/.test(t)) {
      setPerceptionConfig({ reactivity: "expressive" });
      return said("I'll notice a bit more.");
    }
    if (/don'?t comment on my sneez|ignore my sneez|stop saying bless/.test(t)) {
      setPerceptionConfig({ eventReactions: { ...perceptionRef.current!.config().eventReactions, sneeze: false } });
      return said("I won't comment on your sneezes.");
    }
    if (/pause when i raise my hand|watch for my hand/.test(t)) {
      setPerceptionConfig({ handRaisedCanPause: true });
      return said("I'll pause when you raise your hand.");
    }
    return null;
  }, [deviceSel.outputId, setDevice, setEyesMode, setPerceptionConfig]);

  const send = useCallback(
    async (text: string, convId?: string, spoken = false) => {
      const id = convId ?? activeIdRef.current;
      const trimmed = text.trim();
      if (!trimmed || sending) return;
      // Intercept local commands (audio/eyes/reactivity) before a model turn.
      const localReply = await handleLocalCommand(trimmed);
      if (localReply !== null) {
        // #26: speak the confirmation only when you SPOKE the command (and voice is
        // on); a typed command gets a visible text bubble instead of a redundant
        // read-aloud — matching how the model-reply path below treats typed input.
        if (voiceRef.current && spoken) {
          speak(localReply, { ...voiceProfilesRef.current.sable });
        } else if (id) {
          setMessages((m) => [...m, { id: `local_${Date.now()}`, conversationId: id, role: "assistant", content: localReply, createdAt: Date.now() }]);
        }
        return;
      }
      // Foveal vision: an explicit visual question grabs ONE camera frame and lets the
      // model (Ollama, GPU-accelerated) describe it — far more accurate than the tiny
      // in-renderer model, and it runs in a separate process so it never freezes the UI.
      const vq = detectVisualQuestion(trimmed);
      if (vq.visual) {
        if (eyesState.mode === "off") {
          const reply = "My eyes are off right now — turn them on (top bar) and ask me again.";
          if (id) setMessages((m) => [...m, { id: `local_${Date.now()}`, conversationId: id, role: "assistant", content: reply, createdAt: Date.now() }]);
          if (voiceRef.current && spoken) speak(reply, { ...voiceProfilesRef.current.sable });
          return;
        }
        pushTerminal("info", "PERCEIVE", `visual question (${vq.kind}) — capturing a frame for the model`);
        const ok = await captureCamera(); // attaches the frame as a pending image
        if (!ok) {
          const reply = "I couldn't get a clear frame from the camera — try again?";
          if (id) setMessages((m) => [...m, { id: `local_${Date.now()}`, conversationId: id, role: "assistant", content: reply, createdAt: Date.now() }]);
          return;
        }
        // Fall through: the normal turn now runs with the camera image attached.
      }
      if (!id) return;
      setSending(true);
      const images = pendingImagesRef.current;
      pendingImagesRef.current = [];
      setPendingImage(false);
      // Optimistic user bubble.
      const optimistic: Message = {
        id: `local_${Date.now()}`,
        conversationId: id,
        role: "user",
        content: trimmed,
        createdAt: Date.now(),
      };
      setMessages((m) => [...m, optimistic]);
      let reply: Message | undefined;
      try {
        reply = await sable.sendMessage(id, trimmed, undefined, images.length ? images : undefined);
      } finally {
        setMessages(await sable.getMessages(id));
        setStreaming(null);
        await refreshConversations();
        await refreshStatus();
        await refreshMemories();
        setSending(false);
      }
      // Hands-free: Sable speaks its answer while STILL listening, so you can
      // barge in. The mic loop raises its gate during speech and confirms any
      // interruption in silence (pause-then-confirm) — see the loop wiring below.
      // Speak the reply only when you SPOKE to her — typed messages get a text reply,
      // not a redundant read-aloud. (Voice mode must also be on.)
      if (reply && voiceRef.current && spoken && !reply.metadata?.error) {
        setSpeaking(true);
        convRef.current?.setSpeaking(true);
        perceptionRef.current?.sableSpeaking(true); // enter sable_speaking turn-state
        let done = false;
        const finishSpeaking = () => {
          if (done) return;
          done = true;
          setSpeaking(false);
          convRef.current?.setSpeaking(false); // lowers the mic gate back to normal
          perceptionRef.current?.sableSpeaking(false);
        };
        // Watchdog: guarantee the mic gate is lowered even if the audio 'ended'
        // event is missed — otherwise voice input silently goes dead until reload
        // (a prime cause of "sometimes it stops responding"). Sized safely LONGER
        // than the actual speech so it never cuts Sable off early.
        const estMs = Math.min(120_000, 3000 + reply.content.length * 100);
        const wd = setTimeout(finishSpeaking, estMs);
        speak(reply.content, {
          ...voiceProfilesRef.current.sable,
          onEnd: () => {
            clearTimeout(wd);
            finishSpeaking();
          },
        });
      }
    },
    [sending, refreshConversations, refreshStatus, handleLocalCommand, captureCamera, eyesState.mode],
  );

  const setProvider = useCallback(
    async (provider: ProviderId) => {
      sable.setProvider(provider);
      await refreshStatus();
    },
    [refreshStatus],
  );

  // Hands-free voice loop: while voice mode is on, listen continuously and send
  // each completed utterance. Uses a ref so toggling send() doesn't restart it.
  const sendRef = useRef(send);
  sendRef.current = send;
  const sendingRef = useRef(sending);
  sendingRef.current = sending;
  useEffect(() => {
    let cancelled = false;
    if (voiceMode && sttAvailable) {
      setVoiceError("");
      void startWhisperConversation(
        // A completed utterance. If it lands while Sable is speaking, it's a
        // confirmed barge-in: stop speaking for real, then handle the words.
        (text) => {
          let toSend = text;
          // Wake-word gate: in wake-word mode, only act when addressed as "Sable …".
          if (wakeWordRef.current) {
            const m = text.match(/^\s*(?:hey\s+|ok\s+|okay\s+)?sable[\s,.:;!?-]*(.*)$/i);
            if (!m || !m[1]!.trim()) {
              pushTerminal("info", "VOICE", `ignored (say "Sable …"): ${text}`);
              return;
            }
            toSend = m[1]!.trim();
          }
          // Route through the perception engine: it decides whether this yields the
          // turn (real interruption / new question) or is a backchannel to ignore.
          const dec = perceptionRef.current?.onTranscript(toSend);
          if (speakingRef.current) {
            if (dec && !dec.yield) {
              // A backchannel ("yeah", "right") — Sable keeps the floor, nothing sent.
              pushTerminal("info", "VOICE", `backchannel (kept floor): ${toSend}`);
              return;
            }
            // A real interruption — stop speaking and take the words as a new turn.
            stopSpeaking();
            setSpeaking(false);
            convRef.current?.setSpeaking(false);
            perceptionRef.current?.sableSpeaking(false);
          } else if (dec && !dec.send) {
            // Not speaking, but a bare backchannel isn't a turn worth answering.
            pushTerminal("info", "VOICE", `backchannel (ignored): ${toSend}`);
            return;
          }
          // Don't silently drop speech that arrives mid-turn — tell the terminal.
          if (sendingRef.current) {
            pushTerminal("warn", "VOICE", `busy (still answering) — not sent: ${toSend}`);
            return;
          }
          pushTerminal("success", "VOICE", `sending: ${toSend}`);
          void sendRef.current(toSend, undefined, true);
        },
        (st) => setVoiceStatus(st),
        (detail) => {
          setVoiceError(detail);
          pushTerminal("error", "VOICE", detail);
        },
        // Suspected barge-in: go silent immediately so we can confirm in the quiet.
        () => {
          if (speakingRef.current) pauseSpeaking();
        },
        // False alarm (echo/noise): pick up where Sable left off.
        () => {
          if (speakingRef.current) resumeSpeaking();
        },
        // Every transcription result, accepted or not — visible in the terminal.
        (heard, accepted) => pushTerminal(accepted ? "info" : "warn", "VOICE", `heard${accepted ? "" : " (ignored)"}: ${heard}`),
        // Raw mic frames → the perception layer's local sound-event classifier.
        (frame, sr) => perceptionRef.current?.feedFrame(frame, sr),
        // Honor the selected microphone (+ AEC/NS).
        deviceManagerRef.current?.micConstraints(),
      ).then((c) => {
        if (cancelled) {
          c?.stop();
          return;
        }
        convRef.current = c;
      });
    }
    return () => {
      cancelled = true;
      convRef.current?.stop();
      convRef.current = null;
      setVoiceStatus("idle");
    };
  }, [voiceMode, sttAvailable]);

  const configureProvider = useCallback(
    (provider: ProviderId, apiKey: string, model?: string) => {
      sable.configureProvider(provider, { apiKey, model });
    },
    [],
  );

  // Boot.
  useEffect(() => {
    let disposed = false;
    // Coalesce activity/terminal updates so a burst of research events is one render.
    const activityBuf: { current: ActivityItem[] } = { current: [] };
    const terminalBuf: { current: TerminalLine[] } = { current: [] };
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    const flush = () => {
      flushTimer = null;
      if (activityBuf.current.length) {
        const items = activityBuf.current;
        activityBuf.current = [];
        setActivity((prev) => [...items.reverse(), ...prev].slice(0, 60));
      }
      if (terminalBuf.current.length) {
        const lines = terminalBuf.current;
        terminalBuf.current = [];
        setTerminalLog((prev) => [...prev, ...lines].slice(-600));
      }
    };
    const scheduleFlush = () => {
      if (!flushTimer) flushTimer = setTimeout(flush, 220);
    };
    const off = sable.events.onAny((e) => {
      // Drive the live streaming bubble; keep high-frequency deltas out of the
      // activity log so the stream stays readable.
      if (e.type === "MODEL_STREAM_START") {
        const p = e.payload as { conversationId: string; messageId: string };
        if (p.conversationId === activeIdRef.current) setStreaming({ messageId: p.messageId, content: "" });
        return;
      }
      if (e.type === "MODEL_DELTA") {
        const p = e.payload as { conversationId: string; messageId: string; delta: string };
        if (p.conversationId === activeIdRef.current) {
          setStreaming((s) => (s && s.messageId === p.messageId ? { ...s, content: s.content + p.delta } : s));
        }
        return;
      }
      const toast = toastFor(e.type, (e.payload ?? {}) as Record<string, unknown>);
      if (toast) {
        const id = ++toastCounter.current;
        setToasts((t) => [...t, { id, ...toast }].slice(-4));
        setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000);
      }
      // Buffer activity + terminal instead of setState-per-event. Under continuous
      // research (many events/second) a per-event render was a re-render storm — the
      // real cause of general UI lag. A throttled flush (below) coalesces them.
      activityBuf.current.push({ id: ++activityCounter, type: e.type, time: e.timestamp, label: describe(e) });
      terminalBuf.current.push({ id: ++terminalCounter, time: e.timestamp, type: e.type, level: terminalLevel(e.type), detail: terminalDetail(e) });
      scheduleFlush();
      if (e.type === "STATE_CHANGED" || e.type === "MEMORY_STORED" || e.type.startsWith("TOOL"))
        void refreshStatus();
      if (e.type === "MEMORY_STORED") void refreshMemories();
      if (e.type === "STATE_CHANGED") void refreshProfiles();
      if (e.type === "RESEARCH_FINDING") {
        const p = e.payload as { question?: string; conclusion?: string };
        if (p.conclusion) {
          setResearchFlow((prev) => [{ id: ++activityCounter, question: p.question ?? "", text: p.conclusion!, time: e.timestamp }, ...prev].slice(0, 25));
        }
        throttledRefreshResearch();
      } else if (e.type === "RESEARCH_PROGRESS") {
        const p = e.payload as { missionId: string; question: string; stage: string; pct: number };
        setActiveResearch(p); // cheap + live; the heavy view refresh stays throttled
      } else if (e.type === "RESEARCH_STARTED") {
        const p = e.payload as { missionId: string; question: string };
        setActiveResearch({ ...p, stage: "starting", pct: 4 });
        throttledRefreshResearch();
      } else if (e.type === "RESEARCH_COMPLETED" || e.type === "RESEARCH_BLOCKED") {
        setActiveResearch(null);
        throttledRefreshResearch();
      } else if (e.type.startsWith("RESEARCH")) {
        throttledRefreshResearch();
      }
      // MODEL_DELTA/STREAM_START already returned above, so this never runs per token.
      refreshTasks();
    });

    // Seed the terminal with any events already recorded before this subscription.
    setTerminalLog(
      sable.events.history().map((e) => ({
        id: ++terminalCounter,
        time: e.timestamp,
        type: e.type,
        level: terminalLevel(e.type),
        detail: terminalDetail(e),
      })),
    );

    (async () => {
      await sable.init();
      await refreshIdentity();
      await refreshProfiles();
      const list = await sable.listConversations();
      if (list.length === 0) {
        const conv = await sable.createConversation();
        list.push(conv);
      }
      if (disposed) return;
      setConversations(list);
      await openConversation(list[0]!.id);
      await refreshStatus();
      await refreshMemories();
      refreshKnowledge();
      refreshResearch();
      void refreshSoftware();
      setNative((await nativeInfo()) as NativeInfo | undefined);
      setReady(true);
      // Reached a healthy READY state — clear the safe-mode start-failure counter.
      void window.sableNative?.markHealthy?.();
    })();

    const tick = setInterval(() => void refreshStatus(), 1000);
    // Live research pulse: keep budget/pending/queue fresh while autonomous mode
    // works (progress itself streams from events in real time).
    const researchTick = setInterval(() => throttledRefreshResearch(), 4000);
    return () => {
      disposed = true;
      off();
      if (flushTimer) clearTimeout(flushTimer);
      clearInterval(tick);
      clearInterval(researchTick);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // User-relevant notifications only — research and routine model/memory chatter excluded.
  const NOTIFY_TYPES = new Set([
    "TASK_COMPLETED", "DEPLOY_APPLIED", "DEPLOY_ROLLED_BACK", "SELF_MOD_PROPOSED",
    "SELF_MOD_APPLIED", "ERROR", "AUTO_REPAIR_DONE", "SENTINEL_ISSUE",
  ]);
  const notifications = activity.filter((a) => NOTIFY_TYPES.has(a.type)).slice(0, 30);
  const unreadNotifications = notifications.filter((n) => n.time > notifSeenAt).length;

  return {
    ready,
    notifications,
    unreadNotifications,
    markNotificationsSeen,
    // Chats library sees only non-flushed conversations; the rest are preserved.
    conversations: conversations.filter((c) => !flushedIds.has(c.id)),
    flushedConversations: conversations.filter((c) => flushedIds.has(c.id)),
    flushChats,
    restoreChat,
    restoreAllChats,
    activeId,
    messages,
    status,
    activity,
    health,
    exportDiagnostics,
    terminalLog,
    clearTerminal,
    researchAvailable,
    researchOnline,
    researchMissions,
    researchReports,
    vaultCounts,
    researchBusy,
    researchAutonomous,
    researchStatus,
    activeResearch,
    researchFlow,
    researchContradictions,
    researchInterests,
    researchGraph,
    researchMind,
    revisionNotices,
    promoteUnderstanding,
    dismissRevisionNotice,
    repairKnowledgeGraph,
    setResearchInterests,
    researchProposals,
    proposeImprovement,
    setProposalStatus,
    setResearchAutonomous,
    dispatchResearch,
    sending,
    streaming,
    memories,
    native,
    tools,
    agents,
    skills,
    ownerName,
    autonomy,
    initialized,
    identity,
    completeInit,
    verifyOwner,
    lockOwner,
    recoverOwner,
    backupIdentity,
    backupAll,
    restoreIdentity,
    software,
    checkUpdates,
    refreshIdentity,
    pendingPermission,
    resolvePermission,
    pendingSelfMod,
    resolveSelfMod,
    toasts,
    dismissToast,
    selfModLog,
    selfModEnabled,
    toggleSelfMod,
    sentinelStatus,
    sentinelAvailable,
    toggleSentinel,
    autoRepairEnabled,
    toggleAutoRepair,
    knowledgeAvailable,
    knowledgeDocs,
    ingestDocument,
    removeDocument,
    metrics,
    tasks,
    scheduledTasks,
    removeScheduled,
    profiles,
    activeProfile,
    switchProfile,
    createProfile,
    removeProfile,
    publicBio,
    savePublicBio,
    voiceMode,
    speaking,
    voiceStatus,
    voiceError,
    toggleVoice,
    ttsAvailable,
    sttAvailable,
    voiceEngine,
    wakeWord,
    setWakeWord,
    voiceProfiles,
    setVoiceProfile,
    perceptionConfig,
    setPerceptionConfig,
    eyesState,
    setEyesMode,
    deviceLists,
    deviceSel,
    setDevice,
    previewVoice,
    voiceDiag,
    newConversation,
    clearActiveConversation,
    openConversation,
    deleteConversation,
    send,
    searchConversations,
    exportAllData,
    captureScreen,
    captureCamera,
    clearPendingImage,
    pendingImage,
    setProvider,
    configureProvider,
  };
}

function truncate(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

function describe(e: SableEvent): string {
  const p = e.payload as Record<string, unknown>;
  switch (e.type) {
    case "USER_MESSAGE":
      return "User message received";
    case "MEMORY_RETRIEVED":
      return `Context assembled (${p.count ?? 0} msgs)`;
    case "MEMORY_STORED":
      return `Learned: ${truncate(String(p.fact ?? ""), 46)}`;
    case "MODEL_REQUEST":
      return `Model request → ${String(p.provider ?? "")}`;
    case "MODEL_RESPONSE":
      return `Model response (${p.latencyMs ?? "?"}ms)`;
    case "TOOL_STARTED":
      return `Tool started: ${String(p.tool ?? "")}`;
    case "TOOL_COMPLETED":
      return `Tool completed: ${String(p.tool ?? "")}`;
    case "TOOL_FAILED":
      return `Tool failed: ${String(p.tool ?? "")}`;
    case "AGENT_STARTED":
      return `Agent started: ${String(p.agent ?? "")}`;
    case "AGENT_COMPLETED":
      return `Agent completed: ${String(p.agent ?? "")}`;
    case "SKILL_APPLIED":
      return `Applied skill: ${(p.skills as string[] | undefined)?.join(", ") ?? ""}`;
    case "TASK_CREATED":
      return `Task created: ${String(p.label ?? "")}`;
    case "TASK_COMPLETED":
      return `Task ${String(p.status ?? "done")}`;
    case "STATE_CHANGED":
      return `State → ${String(p.state ?? "")}`;
    case "PERMISSION_REQUESTED":
      return `Permission requested: ${String(p.permission ?? "")}`;
    case "PERMISSION_DECIDED":
      return `Permission ${p.granted ? "granted" : "denied"}`;
    case "ERROR":
      return `Error: ${String(p.error ?? "")}`;
    default:
      return e.type;
  }
}
