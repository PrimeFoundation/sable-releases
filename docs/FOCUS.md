# Sable — Focus List

A living, prioritized view of **what to work on next**, kept separate from the
historical version plan in [ROADMAP.md](ROADMAP.md). Updated 2026-08-12, after the
0.2.12 cognition line (Aeon's mind) and the retrieval reranker.

Legend: 🔴 high · 🟡 medium · 🟢 nice-to-have · ⏸ blocked/needs-owner.

---

## 0. Owner ideas & active backlog (newest on top)

- 🟡 **Visible, live self-modification.** Sable can already write/rewrite her own code via
  the owner-gated Forge (validated on an isolated branch, reversible). The owner wants this
  to happen *in front of his eyes* — a live view of Sable proposing, writing, validating,
  and applying code to herself, not a hidden background process. Surface the Forge flow
  (diff, validation, apply/rollback) as a watchable, real-time UI. Note: "can't touch code"
  applies ONLY to Aeon's autonomous research (advisory); Sable's self-modification is a
  first-class capability.

- 🔴 **Move SableCore off the renderer thread.** It runs in the renderer today, so
  autonomous research (embedding searches over 1000s of claims, graph work) competes
  with the UI → scroll jank. Throttling + bounded panels (done) removed the acute
  jank, but the real fix is running the core in the main process or a worker behind
  IPC. Biggest remaining perf lever.
- 🟡 **Sable's own memory of what Aeon tells her** (owner idea). A caching layer: when
  Aeon hands Sable knowledge, she stores a copy she can recall directly, sparing his
  budget and freeing him. Hazard = staleness + provenance (Aeon revises/re-verifies;
  a naive cache drifts and could drop his confidence/sources). **Blocked on owner
  answers** (staleness policy, provenance, relation to her existing learned-facts
  memory) — do not build until clarified, per owner's "don't tweak too far" note.
- 🟢 **Raise the research budget as Aeon proves reliable; eventually Sable relies on
  Aeon instead of a hard budget** (owner, "someday").
- ✅ **Study breaks** — budget-free study now runs regularly during research (78de8ee-ish).
- ✅ **"0 understandings" fix** — consolidation is now self-directed (78de8ee).
- ✅ **Graph 0-links repair** — re-index + rebuild, one-click + self-healing (ca7da16).
- ✅ **Scroll perf + mind "terminals"** — throttled refresh, bounded scroll cards (dd9b860).

## 1. Strategic focus (where the product goes)

### 🔴 Make the mind VISIBLE
Aeon now consolidates, conjectures, focuses, forgets, and draws cross-domain
insights — but almost none of it is surfaced in the UI. The inner life is the
product's soul; it should be legible.
- A "Mind" panel: current train of thought, latest understandings, open
  hypotheses (with their verdicts), recent cross-domain insights, and Aeon's
  self-history timeline.
- Sable should reference these in conversation ("Aeon's been preoccupied with X",
  "he hypothesized Y and found he was wrong").

### 🔴 Prove the mind works end-to-end on real models
Everything is unit-tested with stubs. Run a long autonomous session on real
Ollama (qwen2.5 + nomic-embed) and watch curiosity → hypothesis → association →
consolidation actually fire, then tune the cadences/thresholds against reality.

### 🟡 Voice as the primary interface
Home is voice-first by design. Finish the loop: speaker audition + parameter
tuning (needs owner's ears), barge-in robustness, and wake-word reliability.

### 🟡 Trust & belief graduation
Autonomous research caps at "validated." Design the owner-gated path from
validated → trusted → integrated, so vetted knowledge can become belief Sable
acts on with confidence.

### 🟢 Association → hypothesis loop
Today an insight seeds a curiosity question. Close the loop: let a strong
cross-domain insight seed a *hypothesis* directly, so Aeon tests his own analogies.

---

## 2. Polish checklist (making what exists feel finished)

### Cognition surfacing
- [ ] `mindSnapshot()` on Core → counts + latest of understandings / hypotheses /
      insights / focus, for the UI and health view. *(started this pass)*
- [ ] Show Aeon's current focus as a subtle live indicator in the HUD.

### Retrieval
- [ ] Verify the BGE cross-encoder path on a real model pull
      (`VITE_SABLE_RERANKER=bge`); confirm the lexical fallback triggers cleanly
      when the download is blocked.
- [ ] Extend the reranker to KnowledgeBase (document RAG) and to research source
      selection — same seam, more precision where it matters.

### UI / HUD
- [ ] Right-hand panel pass (density, spacing, empty states).
- [ ] Consistent empty/loading/error states across panels (no raw errors, no
      dead space).
- [ ] Verify collapsible sidebars never black-screen at any width (regression
      guard for the grid-placement fix).

### Voice / conversation
- [ ] Confirm "new topic" / "branch off" feel right in live voice (shipped in
      0.2.12; needs real-ear validation).
- [ ] Make sure mechanical failures never leak into speech (persona rule shipped;
      validate under real research load).

### Robustness
- [ ] Audit every background subsystem for graceful degradation when Ollama /
      embedder / net is absent (spot-check: no red errors on a fresh machine).
- [ ] Confirm autonomous research truly yields to live turns under load.

---

## 3. Deferred / blocked (owner action or external)

- ⏸ **Code-signing certificate** — production auto-updates stay DISABLED until the
  owner provides the signing cert + private-key workflow. (Architecture ready.)
- ⏸ **Discord bot go-live** — needs the owner to create the Discord app and place
  the token in `%APPDATA%\@sable\desktop\.sable-discord.json`. (Code ready.)
- ⏸ **Voice speaker audition** — needs the owner's ears to pick from the 904
  LibriTTS voices and tune parameters.
- 🟢 **SearXNG** private meta-search — optional backend already supported via
  `SABLE_SEARXNG_URL`; document a one-command local setup.

---

## Done recently (0.2.12 line)

Topic-reset + blocked-research fix · hypothesis formation & belief revision ·
train of thought / focus · selective forgetting · cross-domain association ·
two-stage retrieval reranker.

**Then the four-item focus pass (in order):**
1. **Research quality** — killed placeholder conclusions and junk findings in
   synthesis; verified live on qwen2.5:3b. `78ccf4b`
2. **Made the mind visible** — Aeon's Mind panel in the Research view (focus +
   understandings/hypotheses/insights). `634a1be`
3. **Tuned the cognitive rhythm** — one config (`research/cognition.ts`), the
   firing order documented, invariants locked by test. `407fd40`
4. **Trust graduation** — owner-gated validated → trusted → integrated; trusted
   claims surface as settled knowledge Sable can state plainly. `407fd40`+

372 core tests green; monorepo typecheck clean. Not yet packaged past 0.2.12.

**Still open from the polish checklist:** a UI control to actually *promote*
belief (button on a claim/understanding → trusted), a "trusted" badge in the
Mind panel, and the BGE reranker verification on a real model pull.
