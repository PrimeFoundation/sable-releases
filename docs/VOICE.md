# Sable Voice — barge-in and echo

Sable is hands-free: it listens continuously (local Whisper STT on the GPU) and
speaks its replies (TTS). The hard problem in any always-listening voice system
is **letting you interrupt** ("barge-in") without the assistant hearing *itself*
and reacting to its own voice.

## The core technique: pause-then-confirm

We do **not** rely on echo cancellation being good enough. Instead:

1. While Sable speaks, the mic stays live (it is not muted) with a raised
   detection gate, so only a real, sustained voice registers.
2. The instant a possible interruption is detected, Sable **pauses** its speech —
   it goes silent immediately.
3. We confirm **in that silence**: the incoming audio is transcribed. Because
   Sable is quiet, its own output can't contaminate the check.
   - Real words → cancel the rest of the reply and handle what you said.
   - Nothing real (echo/noise) → **resume** the reply where it left off.

This is echo-robust *by construction*: confirmation always happens while Sable
isn't making sound, so it works even on hardware without good acoustic echo
cancellation. Implemented in `voice/whisper.ts` (`onSpeechStart` / `onSpeechAbort`)
and `voice/speech.ts` (`pauseSpeaking` / `resumeSpeaking`), wired in `useSable`.

Today's detector also benefits from the browser's `echoCancellation` +
`noiseSuppression` (already enabled on the mic) when running on a laptop.

## The dedicated-device scenario (e.g. Sable as its own smart speaker)

On an Echo-Dot-style device, mic and speaker share an enclosure and the browser's
software AEC may be absent or insufficient. Pause-then-confirm still works there —
that's why it was chosen — but for a truly seamless far-field experience the path
is:

1. **A controllable TTS.** `speechSynthesis` is a black box — we get no access to
   the audio it plays, so we can't use it as an echo reference. Moving to a local
   neural TTS (e.g. Piper) that yields a **PCM stream we route through Web Audio**
   gives us the exact output signal.
2. **Reference-based AEC.** With that reference, an adaptive echo canceller
   (NLMS-style, in an `AudioWorklet`) can subtract Sable's known output from the
   mic in real time — true full-duplex barge-in, no pausing needed.
3. **Wake-word as a robust trigger.** A tiny on-device wake-word ("Sable") is
   inherently echo-resistant (it matches a specific pattern, not just energy) and
   gives an unambiguous way to cut in even in noise.
4. **Hardware AEC.** A real device would typically also have a hardware echo
   canceller in the mic array; the software path above is the fallback and the
   development-machine story.

Order of adoption: pause-then-confirm (done) → controllable neural TTS →
reference AEC + wake-word. Steps 2–4 are part of the larger voice pass (tabled
for now), but the seam (`Conversation.setSpeaking`, the STT/TTS split behind
`voice/`) is already shaped so they slot in without touching the UI.
