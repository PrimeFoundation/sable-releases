# Sable — Owner Issue Tracker (0.3.x testing)

Durable record of everything Marcus reported. Status: ✅ fixed · 🔧 in progress · ⏳ pending · 🔎 needs investigation. Do NOT drop any of these.

## From the big screenshot batch (post-0.3.1)
1. ✅ Profile menu popped a top "System & Settings" bar instead of opening; had to click the right side — fixed (nav-foot position:relative).
2. ✅ Voice dead / no greeting / `_OrtGetInputOutputMetadata` error — fixed (synced ort wasm + auto-sync).
3. ✅ Voice settings auto-play on select instead of waiting for Test — fixed (preview only on Test). ⏳ still ~2s synth lag on preview.
4. ✅ Reactivity/Care dials removed — she learns/judges that herself; sneeze/wellbeing kept as built-in opt-outs.
5. ✅ "ModelWarmup" label had no space + cut-off text — fixed (humanized + wraps).
6. ⏳ Settings should be easier to scan + more pleasing (part of UI redesign).
7. 🔎 Eyes: waved at camera, no response — investigate (see #24).
8. ⏳ Devices/routing: Sable should control it by default; add a spoken "I'll take control of input/output routing" that hands control to the owner until they say otherwise.
9. ⏳ UI overhaul needs a LOT more work — research proper web + app UI/UX design and redo, not off-the-cuff.
10. ⏳ Redesign the Research tab (it's a mess).
11. ⏳ Smooth the border/divider lines — make it feel more seamless.
12. ✅ Tasks tab is redundant → show ONLY scheduled tasks (not every conversation turn). Verified by data-flow trace: TasksView renders only its `scheduled` prop, sourced from `sable.listScheduled()` → `scheduler.list()` (SableCore.ts:782) — conversation turns live in the separate messages/conversation store and are never passed in. Static guarantee, no runtime needed. (If turns still surface anywhere, it's a different activity/notifications surface — see #33.)
13. ⏳ Connected-apps tab (Gmail, Discord, Twitch, any app) — lives in the profile MENU, not the sidebar. Future.
14. ⏳ Pulsing status dots cut into the "Connected" line — fix spacing.
15. ⏳ Sable Core rail needs to look clean/professional (design-tutorial quality, not ad-hoc).
16. ✅ Eyes could be turned off from main screen but not on — fixed (toggle both ways).
17. ✅ Eyes had no icon (unlike voice) — fixed (real eye icon) + moved to the top bar next to Voice.
18. ⏳ On the Chats page, the page title "Chats" next to the sidebar "Chats" reads redundant/stranded — rework.
19. ✅ Identity: said "I am Marcus, the creator" — fixed (persona hardened; she's Sable, not her creator).
20. ✅ Create a new chat while in one + exit (back, non-destructive) + keep delete — fixed (‹ Chats + New chat + quiet Delete icon, repositioned).

## Follow-ups (post-0.3.2)
21. 🔎 "Can you see me?" → "I couldn't quite make that out" — foveal vision returns empty. Investigate (Florence local-load / webgpu / frame quality).
22. ⏳ UI is laggy — clicking Notifications took a second to register. Reduce renderer churn (task/activity re-renders, perception loop contention).
23. ✅ Every conversation turn pops up as a Task — stop showing turns in the Tasks tab (ties to #12). Resolved with #12: the Tasks tab is fed only by `listScheduled()`; turns are never injected. TasksView's own header comment states it ("Ordinary back-and-forth conversation is NOT a task and never shows here").
24. ⏳ "I don't need a chat box for every conversation — Sable should just keep our conversations in her memory." Rethink the chats-as-sessions model toward continuous memory.
25. ⏳ She feels "stale" — corporate replies like "How can I assist you today?" (the persona forbids this; small 3B model may be ignoring it — verify persona is applied / consider stronger model for chat).
    - VERIFIED persona IS applied: ContextManager.assemble() sends buildSystemPrompt() as the `system` prompt every turn (ContextManager.ts:64-78), and persona.ts STYLE/CONVERSATION explicitly bans "Certainly/Absolutely/I'd be happy to/Great question" etc. (persona.ts:68-69). So this is NOT a missing-wiring bug — root cause is model adherence: a 3B local model under-weights a long, dense constitution.
    - Levers (owner's call, both need Marcus): (a) use a stronger chat model; (b) authorize a persona/prompt restructure so the anti-corporate + register guidance sits earlier/tighter (small models weight early tokens more). NOTE: persona.ts is owner-gated (Forge Constitution) — not editable autonomously, so left ⏳ pending your decision.
    - 🔧 IMPLEMENTED (owner-directed, "router VOICE directive" approach): (1) `VOICE_DIRECTIVE` in CognitiveRouter — a compact register contract injected on EVERY conversational turn (incl. trivial ones, which previously got no directive → the leak). persona.ts untouched, so identity is stable across 3B/7B/cloud. (2) Local baseline moved to `qwen2.5:7b`; 3B stays the "light" tier for trivial turns. (3) A deterministic persona-adherence eval harness (`scorePersonaAdherence`/`runPersonaEval`/`PERSONA_PROBES`, exported from @sable/core) + `scripts/eval-persona.mjs` + docs/PERSONA_EVAL.md to compare 3B vs 7B vs cloud. 492+7 tests green. REMAINING (owner, needs the running machine): run the eval on real Ollama/models, confirm 7B+VOICE clears your register bar at acceptable latency, then keep 7B as the local default; cloud stays an escalation path, not the register fix.
26. ✅ When the owner TYPES a message, she speaks the reply aloud (redundant) — only speak replies to SPOKEN input. Fixed: the model-reply path already gated on `spoken`, but local-command confirmations (eyes/audio/reactivity, e.g. "eyes off") were spoken unconditionally via handleLocalCommand's `said()`. Now the speak/show decision lives in `send`: spoken input → speak (voice on), typed input → a visible assistant text bubble instead of a read-aloud. UI-layer change (useSable.ts) — verified by typecheck + reasoning; no unit harness for that hook.

## Big directions (filed to memory, not immediate)
- Self-operating & self-healing: hands (computer-use) + screen-sight + Sentinel test partners + self-detect/heal + owner-gated Forge.
- Presence-gated delivery of completed tasks + assistant etiquette.
- Bundle assets over size-optimizing (personal AI, optimize later).
- Always paste content/checklists in chat (owner can't open doc links).

## Follow-ups (post-0.3.3) — camera works (CPU delegate fixed it), but:
27. ✅ Camera tracking works now (MediaPipe CPU delegate).
28. ⏳ Visual DESCRIPTION quality is bad — Florence-2-base hallucinated: called a man a woman, grey shirt→blue, black hair→brown, invented a white blanket. RESEARCH better local VLM (Moondream2 / Florence-2-large / Qwen2-VL-2B / SmolVLM2) + more fluid tracking. SHOW THE WORK.
29. ⏳ STILL LAGGY — froze ~a minute clicking tabs. Prime suspect: Florence VLM inference blocks the renderer thread; also MediaPipe CPU loop + SableCore-in-renderer contention. Move heavy inference to a Web Worker.
30. 🔧 "achoo achoo" → she said "you are experiencing some discomfort" (distress), not sneeze→"Bless you". PARTIAL FIX (verbal-achoo half, tested): new core `verbalNonverbal(text)` recognizes sneeze onomatopoeia (achoo/atchoo/ahchoo/achew/atishoo, repeats, separators) and the controller now routes such a transcript as a `human_nonverbal` sneeze → "Bless you" aside instead of a model turn. Unit-tested + an end-to-end assertion in perception.test.ts. STILL OPEN (YAMNet-mapping half): when the sound classifier itself mislabels a sneeze as distress, the fix needs the real YAMNet category output for an "achoo" (running app + mic) — not blind-patched here, per the "verify on real data" doctrine (see line 60).
31. ✅ She repeated "want to correct me" several times — gesture asides (head_shake/clarify) had NO cooldown. Fixed: PerceptionEngine.observeVision now gates spoken vision asides with a per-kind cooldown (reuses reactionCooldownMs, 15s), downgrading a still-cooling aside to a silent "continue" — mirroring how the audio path defers to SocialPolicy. Previously the only guard lived in the untested desktop controller; the dedup now lives in core with unit tests (perception-vision.test.ts). A sustained head shake re-scores every frame, which is what caused the repeats.
32. ✅ Needless permission approvals — save_note popped a "PERMISSION REQUEST / Execute tool save_note". Fixed: save_note now declares the new auto-granted MEMORY_WRITE capability (mirrors RESEARCH_WRITE) — never prompts, but still flows through the PermissionManager so each write emits PERMISSION_REQUESTED/DECIDED audit events instead of bypassing the system silently. Resolves the code/doc mismatch (tool previously declared `permissions=[]` under a stale "requires CREATE" docstring).
33. ✅ Aeon posts research at the bottom of the screen (toast). Verified suppressed by design: floating toasts come only from `toastFor()`, a whitelist (SELF_CHECK*/AUTO_REPAIR_DONE/DEPLOY_*/NOTIFICATION) that returns null for everything else — research event types included (explicit comment at useSable.ts:75). The generic NOTIFICATION toast is emitted only by owner-defined triggers (SableCore.ts:266), never by research. So research stays in the Research tab unless the owner deliberately sets a trigger on it. Static guarantee.
34. ⏳ Dedicated Aeon section in Sable (beyond the Research tab).
35. ⏳ Accelerate Sentinel's partners (self-testing) to catch these regressions.

## 0.3.5 — stability pass
- ✅ (#28 root cause) Vault 0-LINKS FIXED: startup auto-repair called rebuildGraph (edges only) on a STALE/EMPTY index → 0 edges. Now uses repairGraph() (RE-INDEX then rebuild), gated on graphNeedsRepair(). His 4182 claims will build links on next launch.
- ✅ (#29 perf) Edge rebuild is now pure in-memory (searchById reuses stored vectors — no re-embedding thousands of claims). Repair is fast, no Ollama flood.
- ✅ (#22/#29 perf) Activity/terminal updates are BATCHED (220ms) instead of setState-per-event — kills the re-render storm from continuous research (a real lag source).

## VERIFICATION (0.3.5) — done by connecting to real data
- ✅ VERIFIED #28 (0-links): loaded owner's REAL 361-claim vault snapshot from sable-store.json, confirmed index had 0 stored embeddings (root cause), then embedded all 361 statements through his live Ollama (nomic-embed-text) and ran the repair logic → **1198 links** produced (was 0). The fix is proven on real data, not asserted. (UI showed "4182 claims" but the snapshot holds 361 — worth reconciling that count separately.)
- Note: lag reducers (batched events, in-memory rebuild) are TWEAKED, not yet verified on the owner's running machine.
- Approach to reuse: verify fixes by connecting to Sable's real state (userData/sable-store.json + his Ollama) instead of asserting. Basis for an in-app verify tool / Sentinel test-partners.

## 0.3.6 — CRITICAL persistence fix (root cause verified)
- ✅ ROOT CAUSE (verified by simulation): a realistic vault snapshot with the embeddings index is ~72 MB (index = 4735×768 floats ≈ 50 MB). Pushing 72 MB through Electron IPC on every save silently FAILS → disk frozen at 361 while memory grew to 4735. My 0.3.5 auto-repair is what populated that giant index (also the 2-min startup).
- FIX: persistAeon() strips the index before the disk write (rebuildable ~50MB cache); snapshot() stays complete for in-memory restore/tests. Small payload → saves reliably. On load, index is re-embedded in the BACKGROUND (never blocks startup); links only rebuilt when there are none (then they persist and it never rebuilds again). Added a 30s durability-safety-net persist (only when claims changed) + an aeon.persisted log (claims/links) so saving is visible. 481 tests green.
- NOTE: the current in-memory 4735 was never saved and cannot be recovered on upgrade; it re-accumulates via research. Durable from 0.3.6 forward.
