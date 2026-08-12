# Sable Perception — Full-Duplex Audio + Privacy-First Vision (Phase 0 Plan)

**Principle: attention, not surveillance.** Mic and camera are perception tools that
pass every event through "what happened / how confident / is it relevant now / is the
user addressing Sable / would responding help / is now the moment / does the setting
permit it." Default for uncertainty is **quiet observation**. Local, free, private.

This is a **plan** (Phase 0). No feature code is written yet.

## 1. What already exists (reuse, don't rebuild)

| Capability | Today | File |
| --- | --- | --- |
| Local STT | Whisper via transformers.js (WebGPU→WASM), 16 kHz, silence-segmented | `voice/whisper.ts` |
| Barge-in | pause-then-confirm gate (suspect → pause → confirm in silence → yield/resume) | `state/useSable.ts` ~917 |
| Wake word | "Sable …" gate | `useSable` / persona |
| Speaking | Supertonic streaming in **clause chunks** = natural interruption boundaries | `voice/piper.ts` |
| Settings | SystemView panels + localStorage prefs + SableCore prefs | `views/SystemView.tsx` |
| Event bus | `EventBus` (core) for system events | `packages/core/.../EventBus` |

The clause-chunked TTS and the pause-then-confirm gate are the two biggest head starts:
we upgrade them into a formal turn-taking FSM + social-aside insertion, rather than
starting cold.

## 2. Hardware reality (this machine)

RTX 5060 (8 GB, WebGPU + CUDA), 32 GB RAM, i5-14400F (10c), Insta360 Link 2C. Capable of
MediaPipe peripheral vision + a small VLM concurrently with audio. All models chosen are
**local + free**; the design still degrades to CPU/modest hardware via the governor.

## 3. Toolchain — all local, all free, behind interfaces

Every provider sits behind an interface so it can be swapped:

- **VAD**: Silero VAD (ONNX, ~1 MB) via onnxruntime-web — real speech/no-speech, far better
  than a loudness gate. Interface: `VadProvider`.
- **AEC + noise suppression**: baseline via `getUserMedia({ echoCancellation, noiseSuppression,
  autoGainControl })`; upgrade with a WebAudio graph that subtracts Sable's own playback as
  the reference so she never hears herself. Interface: `AudioFrontEnd`.
- **Sound-event classification** (sneeze/cough/laugh/…): MediaPipe **Audio Classifier**
  (YAMNet, local WASM). Interface: `SoundEventProvider`.
- **Peripheral vision**: MediaPipe **Tasks** — FaceLandmarker, HandLandmarker, PoseLandmarker,
  GestureRecognizer (local WASM/WebGPU). Face presence/attention, nod/shake, hand-raised/stop,
  thumbs-up, mouth-motion. Interface: `PeripheralVisionProvider`.
- **Foveal vision** (event-triggered VLM): a small local VLM via transformers.js (already a
  dep) — e.g. Moondream2 / Florence-2 ONNX — loaded on demand, unloaded when idle. Interface:
  `FovealVisionProvider`.
- **STT**: keep the existing Whisper (already an interface seam).

No cloud, no API keys, no subscriptions, no uploads. MediaPipe `.task` bundles + VLM weights
are fetched once into userData (same one-time-setup model as Supertonic), then fully offline.

## 4. New architecture (core modules, provider-agnostic)

One shared **PerceptionBus** — audio and vision NEVER trigger speech independently; they are
fused first.

```
Mic → AudioFrontEnd (AEC/NS/AGC, playback-reference cancel)
    → VAD → Whisper(ASR partials) → DirectedSpeechInference
    → SoundEventProvider (sneeze/cough/laugh/…)             ─┐
Camera (only if eyes enabled) → PeripheralVision (face/hand/ │→ PerceptionBus
   pose/gesture/mouth) ── FovealVision (event-triggered VLM) ─┘   (fused events)
                                                                    │
                        AttentionScorer → attention_score/level     │
                                                                    ▼
                    TurnStateMachine  ←→  SocialPolicy  ←→  PerformanceGovernor
                                                                    │
                                       speak()/stopSpeaking()/aside insertion
```

- **PerceptionBus**: typed multimodal events `{ type, ts, audio?, vision?, cross_modal_confidence,
  current_state, user_turn_likelihood, social_relevance, next_safe_boundary_ms }`. Fuses same-window
  audio+vision (a sneeze seen *and* heard scores higher than either alone).
- **AttentionScorer**: maps a fused event → `attention_score` → level
  `ignore | register_silently | queue_social_aside | prepare_to_yield | yield_immediately |
  ask_for_clarification`. Default uncertain → `ignore`.
- **TurnStateMachine**: `idle_listening | user_speaking | thinking | sable_speaking |
  sable_pausing | social_aside_queued | interrupted | recovery`. Audio is primary for speech;
  vision may raise/lower confidence but never overrides a clear spoken command. Directed speech
  always wins the turn.
- **SocialPolicy**: event → `ignore | register_silently | acknowledge_after_clause |
  acknowledge_after_sentence | brief_check_in | yield_and_listen`, with cooldowns. Emits
  *context* to the dialogue layer ("a light "bless you" fits here"), never a hard-coded string,
  and never "I detected a sneeze."
- **PerformanceGovernor**: priority order mic/AEC/VAD/interruption > TTS > ASR > peripheral
  vision > foveal VLM. Under load: lower cam res/rate, skip stale frames, suspend foveal, keep
  audio responsive; step down one eyes level, never silently up.

## 5. Eyes modes (hard controls)

`eyes_off` (default) = true hard-off: release the webcam device, stop capture, unload vision,
clear frame buffers, retain nothing, show "Sable's eyes are off." No code path touches the
camera. `eyes_on_demand` = camera off until an explicit visual question; capture the minimum,
answer, release. `eyes_passive` = low-res/low-rate peripheral only. `eyes_conversation` =
adaptive peripheral + event-triggered foveal, yields to audio under load. `eyes_active` =
higher-rate + approved foveal, **never auto-enabled**, highly visible indicator + one-click
back to `eyes_off`. A persistent "Eyes" control lives in Settings **and** the main UI, plus a
hotkey hard-off.

## 6. Privacy guarantees (mapped to requirement)

Local only; no frames/landmarks/identity/summaries leave the device; no video recording by
default; no retention after processing; **no facial recognition / age / race / emotion / medical
inference / biometric profiles**; ambiguous cues → tentative internally, usually no comment;
never "I can see you're sad"; visual-history retention is opt-in, disabled by default; camera-on
indicator always visible when active.

## 7. Where it connects (exact seams)

- Audio front-end wraps the `getUserMedia` stream **before** `whisper.ts`; VAD + sound-events tap
  the same 16 kHz frames.
- The pause-then-confirm gate in `useSable` (~917) becomes the `TurnStateMachine`'s
  `sable_speaking` transitions; clause boundaries from `piper.ts` become `next_safe_boundary_ms`.
- Social asides insert between clauses in the streaming player (finish clause → speak aside →
  resume/re-plan).
- Eyes controls + all calibration live in a new **Perception** panel in `SystemView`; direct
  spoken commands ("turn your eyes off", "be less reactive", "don't comment on my sneezes") route
  through the existing command layer and persist locally.
- Debug timeline = a privacy-safe local view (states, VAD, ASR partials, event labels, fusion
  decisions, attention score, governor actions) — no raw audio/images retained.

## 8. Staged build order (each phase ships + tests independently)

**Phase 1 — Audio social layer (the turn-manager).** AudioFrontEnd (AEC/NS + never-hear-self),
Silero VAD, YAMNet sound-events, PerceptionBus (audio-only), AttentionScorer, TurnStateMachine,
SocialPolicy (sneeze→"bless you" after a clause; stop→yield; raised-hand N/A yet; ignore
keyboard/pets/room), settings + debug timeline + tests 4–6, 9–11, 13. **No camera.** Highest
daily value, zero camera risk.

**Phase 2 — Peripheral vision + eyes modes.** MediaPipe face/hand/pose/gesture, the 5 eyes modes
with true hard-off + indicators + hotkey, PerformanceGovernor, settings. Cues feed the same bus
(raised hand → prepare_to_yield; nod → continue/concise; shake → offer correction). Tests 1–3,
7–8, 12, 14.

**Phase 3 — Multimodal fusion + foveal VLM.** Cross-modal confidence, event-triggered local VLM
("what am I holding / read this label"), frame freshness/quality gating (ask for a clearer view
rather than guess), full debug timeline. Tests 12 (visual claims), multimodal fusion cases.

## Implementation status (built)

All three phases are implemented, integrated into the voice loop + Settings, and tested.

- **Phase 1 — hearing** (`packages/core/src/perception/*`, `apps/desktop/src/voice/perception/*`):
  PerceptionEngine + AttentionScorer + TurnStateMachine + SocialPolicy; YAMNet sound-events
  (MediaPipe, bundled local); transcripts + sound-events routed through the engine; asides
  slip in at Supertonic clause boundaries; never-hear-self. Settings → Perception.
- **Phase 2 — eyes**: MediaPipe FaceLandmarker + GestureRecognizer (bundled local); 5 eyes
  modes with a TRUE hard-off (device released, models unloaded, buffers cleared); performance
  governor; Ctrl/Cmd+Shift+E hard-off; a persistent Eyes indicator in the left nav (red when
  live, one click to off) AND Settings → Eyes & Devices; mic/camera/output device selection;
  output routing via setSinkId; headset auto-switch (coded, off by default).
- **Phase 3 — foveal**: detectVisualQuestion + assessFrameQuality (core); FovealVision
  (Florence-2 via transformers.js, lazy, dormant otherwise); `look()` respects the eyes mode
  (`off` declines; `on_demand` opens briefly then releases); wired into send() for
  "what am I holding" / "read this label", asking for a clearer view on a poor frame.
- **Debug timeline**: the developer Terminal streams structured `PERCEIVE`/`VOICE` lines
  (attention level + reason, turn state, sound-event labels, VAD/ASR status, governor notices).
  No raw audio or frames are retained.
- **Tests**: 47 perception tests (audio turn-taking, vision cues + eyes modes, foveal gating).

**Live-validation pending (owner, needs mic/camera/ears)**: real sneeze→"Bless you", stop→yield,
gesture thresholds (nod/shake heuristics), camera-light-off on hard-off, and the first visual
question (downloads Florence-2 ~1 GB once) / first voice fallback (downloads Kokoro once).
Deliberately still baseline: true AEC is browser echo-cancellation (playback-reference upgrade
later); heavier multimodal fusion (correlating a heard + seen sneeze in one window) is wired in
the engine but not yet driven from the renderer.

## 9. Conflicts / risks flagged

- **No doctrine conflict** — the privacy/hard-off/no-biometrics stance *is* Sable's existing
  local-first + owner-sovereignty doctrine. Strong alignment.
- **Renderer thread pressure**: SableCore already runs in the renderer; heavy vision must run in
  Web Workers + WebGPU and yield to audio via the governor, or it will jank the UI.
- **True AEC is the hardest audio piece**: browser `echoCancellation` is the baseline; a
  playback-reference WebAudio subtract is the upgrade. If insufficient, a native WebRTC-APM module
  is the fallback (still local). Flagged as the main technical risk.
- **Scope**: this is a multi-week subsystem. Building it as one blob is how it ends up half-working.
  Staged delivery (Phase 1 → 2 → 3) keeps each piece shippable and testable.
