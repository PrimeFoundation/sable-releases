# Sable Voice

Sable speaks with a **local, fully-offline neural voice** via
[Piper](https://github.com/rhasspy/piper). Nothing Sable says ever leaves the
machine — no cloud, no API key, no per-word cost. This is the deliberate
alternative to services like ElevenLabs: those sound great but are cloud-bound,
which would break Sable's local-first, private-by-design promise. (ElevenLabs is
still useful as a *reference* to pick the vocal character you want — just never
as a runtime dependency, and never by cloning its output into a local model,
which its terms forbid.)

Until Piper is installed, Sable falls back to the built-in OS voice
(e.g. Microsoft Zira on Windows). That's the robotic one — installing Piper is
the upgrade.

## Engine architecture

```
speak(text) ──▶ Piper ready? ──yes──▶ main process spawns piper ──▶ WAV ──▶ renderer plays it
                    │
                    └──no──▶ browser speechSynthesis (OS voice fallback)
```

- Synthesis runs in the **main process** (`electron/tts.ts`); the sandboxed
  renderer never touches the filesystem or child processes.
- The renderer (`src/voice/piper.ts`) just plays the returned WAV and handles
  pause / resume / stop, so barge-in works identically on either engine.
- The engine seam is in `src/voice/speech.ts` — `speak()` prefers Piper and
  falls back automatically if it isn't ready or a synth call fails.

## One-time setup (Windows)

Sable looks for Piper in **`%APPDATA%\Sable\piper`** (the exact folder is shown
in **System → Voice** when Piper isn't found). You can override the locations
with the `SABLE_PIPER_DIR`, `SABLE_PIPER_BIN`, or `SABLE_PIPER_VOICE` env vars.

1. **Get the Piper binary.** Download the latest `piper_windows_amd64.zip` from
   the [Piper releases](https://github.com/rhasspy/piper/releases) and extract it
   so that `piper.exe` (and its DLLs) land in `%APPDATA%\Sable\piper\`.

2. **Get a voice model.** Pick one from the
   [Piper voices list](https://rhasspy.github.io/piper-samples/) — a good
   starting point is a US English medium voice such as `en_US-amy-medium` or
   `en_US-libritts-high`. Download **both** files for the voice:
   - `en_US-amy-medium.onnx`
   - `en_US-amy-medium.onnx.json`

   Put both in the same `%APPDATA%\Sable\piper\` folder. (If you drop in several
   voices, Sable uses the first `*.onnx` alphabetically, or whatever
   `SABLE_PIPER_VOICE` points to.)

3. **Restart Sable.** Open **System → Voice** — it should now read
   *“Local neural · Piper (en_US-amy-medium)”*. Toggle voice on and Sable speaks
   with the neural voice.

## Choosing the character (using ElevenLabs as a reference, cleanly)

Listen to voices on the [Piper samples page](https://rhasspy.github.io/piper-samples/)
and pick the one whose warmth/pace is closest to what you want. If you've heard a
character on ElevenLabs you like, use it as the *target in your ears* and match it
to the nearest Piper voice — that keeps the product 100% local while still aiming
at the sound you're after.

## macOS / Linux

Same idea: download the matching Piper release for your platform, put the `piper`
binary + a voice model in `~/Library/Application Support/Sable/piper` (macOS) or
`~/.config/Sable/piper` (Linux), and restart.
