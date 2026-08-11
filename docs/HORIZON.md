# Sable Horizon — 100 things that make it better than the rest

The bet: mainstream assistants are cloud-bound, stateless between sessions, own
*you* rather than being owned *by* you, and can't touch their own code. Sable's
edge is the opposite on every axis — **local, private, persistent, owned,
agentic, and self-evolving.** This list leans into that edge and closes the gaps.

Status legend: ✅ done · ◐ partial · ▶ next · ○ planned

## A · Memory & learning (remember better than any of them)
1. ✅ Semantic recall — context retrieves memories by MEANING (blended w/ confidence)
2. ✅ Local embedding engine — VectorStore + SemanticIndex + Ollama embedder (offline)
3. ✅ Memory deduplication — near-duplicate reinforcement (conservative, model-free)
4. ○ Memory consolidation — compress/summarize old memories (needs a model)
5. ✅ Episodic vs. semantic — events fade fast (7d), durable facts persist (90d) in recall
6. ✅ Confidence + decay scoring — reinforcement strength + recency-ranked recall
7. ✅ Contradiction detection — polarity-flip supersession (model-free first pass)
8. ✅ Provenance — source (reflection/admin/conversation) + sourceRef on every fact
9. ○ Conversation summarization for long-term recall
10. ○ Entity/relationship memory graph

## B · Reasoning & intelligence
11. ○ Model routing — cheap-local for easy, escalate to bigger for hard
12. ○ Self-critique pass before final answers
13. ○ Hidden reasoning scratchpad
14. ○ Multi-model ensemble for high-stakes answers
15. ○ Confidence calibration & uncertainty surfacing
16. ○ Plan-before-act for multi-step tool use
17. ○ Adaptive verbosity
18. ✅ Token-budgeted context — most-relevant memories that fit, no overflow
19. ✅ Retrieval-augmented generation over local docs — ambient, every turn, cited (no tool call)
20. ○ Self-consistency (sample & vote) for critical tasks

## C · Self-evolution / the Forge (extend the unique advantage)
21. ○ Phase 6 — self-extension: Sable adds new tools/skills to itself
22. ○ Phase 7 — benchmarked self-improvement (measure before/after)
23. ▶ Self-benchmark suite — track its own performance over time
24. ○ Proposal system — written improvement proposals for the owner
25. ✅ Regression memory — the Forge remembers past fixes; flags recurring breakage
26. ○ Multi-attempt repair — try N fixes, keep the best that passes
27. ○ Self-documentation — keep its own docs current
28. ○ Self dependency/security audit
29. ○ Self performance profiling
30. ○ A/B testing of its own changes

## D · Voice & multimodal
31. ○ Wake-word ("Sable") detection
32. ◐ Neural TTS (Piper) — local, offline neural voice behind an engine seam; browser voice as fallback
33. ○ Reference-based echo cancellation (device-grade barge-in)
34. ◐ Better VAD / endpointing
35. ○ Multi-language voice
36. ✅ Vision — screen capture → attach → multimodal model (needs a vision model)
37. ◐ Vision — image input path exists; camera source next
38. ○ Document/PDF understanding
39. ○ Tone/emotion awareness
40. ○ Speaker identification (who's talking)

## E · Agents & tools
41. ◐ Task planning & decomposition (multi-step autonomous work)
42. ○ Tool creation — Sable writes its own tools
43. ○ Filesystem tools (permissioned read/write)
44. ○ Web-browsing agent (navigate + extract)
45. ○ Sandboxed code execution
46. ○ MCP client — connect external tool servers
47. ✅ Scheduled / recurring tasks — once/interval/daily, schedule_task tool, persisted fire loop
48. ✅ Event triggers — notify on whitelisted events (loop-safe), create_trigger tool
49. ◐ Parallel agent orchestration
50. ○ Tool-result caching

## F · Proactivity & ambient intelligence
51. ○ Proactive suggestions (anticipate needs)
52. ○ Background monitoring of the user's systems/files
53. ○ Daily briefing / digest
54. ○ Reminders & follow-ups
55. ◐ Anomaly detection & alerts (the Sentinel generalizes this)
56. ✅ Notifications — toasts surface Sentinel findings, auto-repairs, deploys, rollbacks
57. ○ Useful idle-time work
58. ○ Learn the user's routines/patterns
59. ○ Preemptive information gathering
60. ○ Opportunity identification

## G · Knowledge & retrieval
61. ✅ Local RAG — ingest docs (paste/file) → semantic retrieval → cited answers, on-device
62. ✅ Web search with citations — numbered sources + cite-by-number directive
63. ○ Personal knowledge base
64. ○ Fact-checking / source verification
65. ○ Citation tracking
66. ○ Personal knowledge graph
67. ○ Note-taking & synthesis
68. ○ Deep research agent (multi-source)
69. ○ Long-content summarization
70. ○ Connection-finding across sources

## H · Reliability & observability
71. ✅ Metrics — turns, avg latency, tool success rate, errors, self-changes (live in System)
72. ◐ Structured logging + an in-app log viewer
73. ✅ Health checks & self-diagnostics (Sentinel / self_check)
74. ◐ Graceful degradation everywhere
75. ✅ Retry (exponential backoff) & fallback — model calls survive transient failures
76. ○ Crash recovery & state restoration
77. ○ Performance benchmarking
78. ○ Resource-usage monitoring (CPU/GPU/mem)
79. ○ Error categorization & reporting
80. ○ Uptime / availability tracking

## I · Security & privacy
81. ○ Memory encryption at rest
82. ○ Sandboxed tool execution
83. ◐ Permission audit log (self-mod audit exists)
84. ◐ Data export — full JSON export (conversations + memory); deletion next
85. ◐ Structural prompt-injection defenses
86. ○ OS secret-vault integration (DPAPI/Keychain)
87. ◐ Network egress allowlist
88. ○ Anomaly-based security alerts
89. ○ Zero-knowledge sync (if cloud is ever added)
90. ○ Tamper detection

## J · UX & interface
91. ✅ Rich chat rendering — fenced code blocks (copy), inline code/bold, safe (no innerHTML)
92. ◐ Streaming responses, polished
93. ✅ Command palette (Ctrl/Cmd+K) — ranked fuzzy command search, keyboard-first
94. ✅ Conversation search — content search across all sessions with snippets
95. ◐ Multi-conversation management
96. ◐ Themes (within the brand)
97. ○ Secure remote/mobile access
98. ○ Accessibility (screen reader, contrast, motion)
99. ○ Onboarding & in-app help
100. ◐ Deep settings & preferences

---

**Order of march:** memory quality first (it compounds — better memory makes
everything else smarter), then reliability/observability (so we can see what's
working), then the Forge's higher phases, then knowledge/RAG, then voice/vision,
with UX and security hardening threaded throughout. Each item ships small,
tested, and reversible.
