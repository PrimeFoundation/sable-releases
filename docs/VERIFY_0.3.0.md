# Sable 0.3.0 — Verification Checklist

Everything built this cycle: the new voice, perception (hearing + eyes), temporal
agency, warmer conversation, and the workspace UI overhaul. Check the box, or tell me
what looked off. Items marked ⏳ download a model on first use (one-time, then offline).

## 0. Install & first run
- [ ] Installs and launches; window opens on your main display.
- [ ] Your owner identity + all prior data (chats, memory, research) are intact.
- [ ] Title/version reads 0.3.0.

## 1. Voice — the new neural voice (Supertonic)
- [ ] Turn voice on. Sable greets you — it should be the **new** natural voice, not the old robotic one.
- [ ] Her replies stream in and start speaking quickly (clause-by-clause), not after a long pause.
- [ ] **Settings → Voice**: engine shows "active: supertonic". Pick the **Sable** persona, try voices **F1–F5**, adjust Pace, hit **Test Sable**.
- [ ] Switch to the **Aeon** persona — he should have a distinct, calmer voice.
- [ ] **Audition all voices** renders F1/F2/F3 + Kokoro af_heart (Kokoro is ⏳ first time).

## 2. Perception — hearing (mic on)
- [ ] Say **"stop"** or **"wait"** while she's talking → she yields immediately.
- [ ] Ask a **new question** mid-reply → she yields and answers it.
- [ ] Say **"yeah" / "mm-hm"** while she talks → she keeps going (not treated as a new turn).
- [ ] **Sneeze** (⏳ YAMNet loads first time) → she finishes her sentence, then a light **"Bless you"** — no abrupt cut-off.
- [ ] **Cough several times** → at most one gentle "You okay?" — never alarmist.
- [ ] **Type on the keyboard / background room noise** while she talks → ignored.
- [ ] She never reacts to **her own voice**.
- [ ] **Settings → Perception**: reactivity/care toggles; turn "Acknowledge sneezes" off and confirm she stops.

## 3. Perception — eyes (camera, optional)
- [ ] **Sidebar** shows a persistent **Eyes** control (says "Eyes off"). **Settings → Eyes & Devices** has the 5 modes.
- [ ] Set **Passive/Conversation** → the sidebar Eyes pill turns **red** ("Eyes on"). Camera light comes on.
- [ ] **Raise your hand** while she talks → she pauses and offers the floor (not a hard cut).
- [ ] **Nod** → she keeps going; **shake your head** → she offers "Want to correct me?".
- [ ] Ask **"what am I holding?"** / **"read this label"** (⏳ Florence-2 downloads first time, ~1 GB) → she takes one look and answers; a dark/blurry frame → she asks for a clearer view.
- [ ] **Hard-off**: click the red Eyes pill, or press **Ctrl+Shift+E**, or set mode **Off** → camera light goes **dark**, pill returns to "Eyes off". This is the important privacy check.

## 4. Devices & audio routing
- [ ] **Settings → Eyes & Devices**: mic / camera / audio-output dropdowns list your hardware; changing the camera is picked up.
- [ ] Say **"switch to external audio"** → she responds (you have no externals, so she'll say she doesn't see that device — expected).
- [ ] Say **"eyes off"**, **"only look when I ask"**, **"be less reactive"** → she confirms and it takes effect.

## 5. Temporal agency
- [ ] Ask her to **schedule something** ("every Sunday, review the project" / "remind me in 2 minutes") — it appears in Tasks/scheduled.
- [ ] When a scheduled task fires, she re-evaluates rather than replaying the literal request.

## 6. Conversation feel
- [ ] Casual chat feels **natural** — no "Certainly" / "I'd be happy to" / corporate filler, not every reply a bulleted report.
- [ ] She'll disagree or say "I don't know" plainly when true; failures aren't hidden behind raw errors.

## 7. UI overhaul — the workspace
**Sidebar**
- [ ] Order: **Home · Chats · Tasks · Research · Patch Notes**. No "New Chat" button, no Recent Chats list, no blank "New Conversation".
- [ ] Selected item is **subtle** (quiet surface + slim bar), not a glowing red block.
- [ ] Your name at the bottom opens a menu: **Switch profile · Agents · Tools · Skills · Terminal · System & Settings**.

**Chats**
- [ ] On an empty account: centered **"What would you like to work on?"** with a composer beneath.
- [ ] With chats: compact composer on top, then search, then a clean **list of rows** (not big cards).
- [ ] Opening Chats or typing does **not** create a chat. Only **sending** the first message does. No blank drafts appear.

**Chrome & notifications**
- [ ] Top bar is quiet — **no centered clock**. Right side: **bell · voice · window controls**.
- [ ] Bell opens a panel; empty = **"You're all caught up."** A completed task / approval shows up there (not research). Badge clears when opened.

**Patch Notes**
- [ ] Sidebar shows a **"New"** dot until opened. Releases are newest-first, collapsible, newest expanded, grouped New/Improved/Fixed.

**Per-screen**
- [ ] No duplicate headings anywhere (e.g. no "TASKS · Task Workspace" + "Tasks"). One clear title per screen.
- [ ] **Tasks** empty state is a designed block ("No tasks yet" + explanation), not faint stranded text.
- [ ] **Sable Core** rail (right) is calm; "Activity details" is collapsed by default; labels read Connected/Ready/Healthy, not shouty caps.

**System & Settings**
- [ ] **Chats & History → Flush chats**: confirmation explains it's non-destructive (keeps knowledge); "Flush all" / "older than 30 days"; flushed chats appear in a **restore** area and come back on Restore.

## 8. Known-pending (not regressions — flagged honestly)
- Research view still needs its deeper "summary-first, logs-behind-disclosure" redesign (header is fixed; body is a later pass).
- Active-conversation workspace polish + a full responsive audit (100/125%/narrow) are the remaining overhaul passes.
- Presence-gated delivery ("she tells me about the email when I'm back") is a filed future feature, not in this build.
- True acoustic echo cancellation is still browser-level (playback-reference upgrade later).
- First visual question / first voice-fallback download their models once (⏳), then run offline.

Tell me which boxes fail or feel off and I'll fix them.
