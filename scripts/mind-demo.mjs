/**
 * LIVE mind demo — watch Aeon (and Sable) actually work a problem, driven against
 * the REAL local Ollama model (qwen2.5:3b) and the REAL embedder (nomic-embed-text).
 *
 * To keep it reliable and watchable (not a flaky live-web scrape), Aeon researches
 * over a small CURATED source set spanning two domains — ant-colony foraging and
 * internet packet routing — so the analogy engine has genuine material. Every step
 * of reasoning (synthesis, understanding, cross-domain insight, hypothesis, and
 * Sable's grounded answer) is REAL model work.
 *
 *   Run:  npm run demo:mind   (or: node scripts/mind-demo.mjs)
 *
 * Requires a local Ollama with qwen2.5:3b + nomic-embed-text pulled.
 */
import { build } from "esbuild";
import { pathToFileURL } from "node:url";

const log = (m = "") => console.log(m);
const rule = () => log("─".repeat(72));
const wrap = (s, n = 100) => String(s).replace(new RegExp(`(.{1,${n}})(\\s|$)`, "g"), "$1\n").trimEnd();

// ── A tiny curated "web": real, factual snippets across two different domains. ──
const CORPUS = [
  {
    url: "https://example.org/ants/stigmergy",
    title: "Stigmergy and ant foraging",
    domain: "ant colony foraging",
    text: `Ants find short paths between the nest and food without any central controller. Each ant lays a chemical trail of pheromone as it walks, and prefers to follow stronger trails. Because ants on shorter paths complete the round trip faster, those paths accumulate pheromone more quickly, while pheromone on longer paths evaporates. Over many trips the colony converges on near-shortest paths. This indirect coordination through modifying a shared environment is called stigmergy: simple local rules and a shared medium produce global optimization with no ant having a map.`,
  },
  {
    url: "https://example.org/ants/evaporation",
    title: "Pheromone evaporation as forgetting",
    domain: "ant colony foraging",
    text: `Pheromone evaporation is essential to ant colony optimization. Without it, early trails would lock the colony into the first path found, even if a better one exists. Evaporation lets stale information decay so the colony keeps exploring and can adapt when the environment changes, such as when a food source is exhausted or a shorter path opens.`,
  },
  {
    url: "https://example.org/net/routing",
    title: "How the internet routes packets",
    domain: "internet packet routing",
    text: `Internet routers forward packets toward their destination using routing tables built by distributed protocols. Link-state and distance-vector algorithms let routers exchange information about network costs and independently compute low-cost paths; no single router knows the whole topology. Routes adapt as links fail or congest, and metrics are updated continuously so traffic flows along efficient paths that change over time.`,
  },
  {
    url: "https://example.org/net/congestion",
    title: "Adaptive routing and congestion",
    domain: "internet packet routing",
    text: `Adaptive routing reacts to congestion by raising the cost of busy links so later traffic prefers alternatives, spreading load across the network. Like any feedback system it must balance responsiveness against stability: react too fast and routes oscillate; too slow and congestion persists. Stale route information is aged out so the network keeps adapting to current conditions.`,
  },
  {
    url: "https://example.org/ants/labor",
    title: "Division of labor in ant colonies",
    domain: "ant colony foraging",
    text: `Ant colonies allocate workers to tasks such as foraging, nursing, and nest maintenance without any manager assigning roles. Each ant adjusts its behavior from local cues — how often it encounters ants doing other tasks — so the colony reallocates its workforce as needs change. This decentralized division of labor keeps the colony responsive to disturbances.`,
  },
  {
    url: "https://example.org/ants/quorum",
    title: "Quorum sensing in colony decisions",
    domain: "ant colony foraging",
    text: `When choosing a new nest, ant scouts assess candidate sites and recruit others. A site is committed to only once the number of ants there passes a quorum threshold. This threshold turns many noisy individual assessments into one reliable collective decision, trading a little speed for much better accuracy.`,
  },
  {
    url: "https://example.org/net/bgp",
    title: "Autonomous systems and BGP",
    domain: "internet packet routing",
    text: `The internet is a network of autonomous systems that each make local routing decisions using the Border Gateway Protocol. An AS advertises which destinations it can reach and selects among received routes by policy and path attributes. No authority dictates global routes; reachability emerges from many independent local policies interacting.`,
  },
  {
    url: "https://example.org/net/ecmp",
    title: "Load balancing across equal paths",
    domain: "internet packet routing",
    text: `Equal-cost multi-path routing spreads traffic across several equally good paths instead of overloading one. Each router makes a purely local decision about which path a flow takes, yet the aggregate effect is better use of total network capacity and improved throughput — a global benefit from local choices.`,
  },
];

// A ResearchNet over the curated corpus: keyword search + full-text fetch.
function curatedNet() {
  return {
    async webSearch(query) {
      const q = query.toLowerCase();
      const scored = CORPUS.map((d) => {
        const hay = (d.title + " " + d.text + " " + d.domain).toLowerCase();
        const score = q.split(/\W+/).filter((w) => w.length > 3).reduce((n, w) => n + (hay.includes(w) ? 1 : 0), 0);
        return { d, score };
      });
      return scored
        .filter((s) => s.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3)
        .map((s) => ({ title: s.d.title, url: s.d.url }));
    },
    async fetchUrl(url) {
      const d = CORPUS.find((x) => x.url === url);
      return d ? { ok: true, title: d.title, text: d.text } : { ok: false };
    },
  };
}

async function main() {
  log("Bundling the real core…");
  const out = "scripts/_mind-demo-engine.mjs";
  await build({ entryPoints: ["scripts/_mind-demo-entry.ts"], outfile: out, format: "esm", platform: "node", bundle: true });
  const E = await import(pathToFileURL(process.cwd() + "/" + out).href);

  const provider = new E.OllamaProvider();
  const ready = await provider.healthCheck?.().catch(() => null);
  const embedder = new E.OllamaEmbeddingProvider();
  const net = curatedNet();

  // Aeon reasons as HIMSELF — his persona is the system prompt on every call,
  // exactly as SableCore wires it in the real app.
  const model = {
    async synthesize(prompt) {
      const res = await provider.complete({ messages: [{ role: "user", content: prompt }], system: E.AEON_PERSONA, temperature: 0.2 });
      return res.content;
    },
  };

  rule();
  log("AEON — a research intelligence working two problems, then thinking across them");
  log(`(model: ${provider.currentModel?.() ?? "qwen2.5:3b"} · embedder: nomic-embed-text · real inference)`);
  rule();

  const aeon = new E.Aeon({ embedder, net, model });
  aeon.setInterests(["ant colony foraging", "internet packet routing"]);

  // 1 & 2 — research each domain (real search → fetch → cited synthesis → claims).
  for (const q of [
    { objective: "Understand ant foraging", question: "How do ant colonies find short paths to food without a central controller?" },
    { objective: "Understand ant adaptation", question: "Why is pheromone evaporation important for ant colonies to keep adapting?" },
    { objective: "Understand ant labor", question: "How do ant colonies divide labor among workers without a manager?" },
    { objective: "Understand internet routing", question: "How does the internet route packets efficiently without any router knowing the whole network?" },
    { objective: "Understand adaptive routing", question: "How does adaptive routing respond to congestion and changing conditions?" },
    { objective: "Understand BGP", question: "How do autonomous systems on the internet choose routes using BGP?" },
  ]) {
    log(`\n▶ RESEARCH: ${q.question}`);
    const { report } = await aeon.dispatchAndRun({ ...q, origin: "owner", depth: 2 });
    if (report) {
      log(`  conclusion: ${wrap(report.conclusion, 96).replace(/\n/g, "\n  ")}`);
      log(`  key findings:`);
      for (const f of (report.keyFindings || []).slice(0, 4)) log(`    · ${wrap(f, 92).replace(/\n/g, "\n      ")}`);
      log(`  sources: ${report.sources.map((s) => s.title).join("; ")}   confidence: ${report.confidence.toFixed(2)}`);
    } else {
      log("  (no report — research was blocked)");
    }
  }

  // 3 — CONSOLIDATE each interest into a connected understanding.
  log("\n▶ CONSOLIDATE — distilling claims into understanding");
  for (let i = 0; i < 2; i++) {
    const u = await aeon.consolidate();
    if (u) log(`  understanding of "${u.topic}" (conf ${u.confidence.toFixed(2)}):\n  ${wrap(u.summary, 96).replace(/\n/g, "\n  ")}`);
  }

  // 4 — CROSS-DOMAIN ASSOCIATION — the closest thing to original thought.
  log("\n▶ ASSOCIATE — looking for a non-obvious link across the two domains");
  const ins = await aeon.findAssociation();
  if (ins) {
    log(`  INSIGHT: ${wrap(ins.statement, 96).replace(/\n/g, "\n  ")}`);
    log(`  → new question it seeds: ${wrap(ins.question, 92).replace(/\n/g, "\n    ")}`);
  } else {
    log("  (no strong cross-domain link surfaced this pass)");
  }

  // 5 — HYPOTHESIS — a falsifiable conjecture.
  log("\n▶ HYPOTHESIZE — forming a testable conjecture from what he knows");
  const h = await aeon.formHypothesis();
  if (h) {
    log(`  HYPOTHESIS: ${wrap(h.statement, 96).replace(/\n/g, "\n  ")}`);
    log(`  rationale:  ${wrap(h.rationale, 96).replace(/\n/g, "\n  ")}`);
  } else {
    log("  (no hypothesis formed this pass)");
  }

  const c = aeon.vaultCounts();
  log(`\n  Aeon's mind now: ${c.claims} claims · ${c.sources} sources · ${aeon.listUnderstandings().length} understandings · ${aeon.listHypotheses().length} hypotheses · ${aeon.listInsights().length} insights`);

  // ── SABLE — answering the owner, grounded in what her brother learned. ──
  rule();
  log("SABLE — answering the owner, drawing on Aeon's knowledge");
  rule();
  const sable = new E.SableCore({ storage: new E.MemoryStorageAdapter(), embedder, net, autoDetectProvider: true });
  await sable.init();
  await sable.setResearchInterests(["ant colony foraging", "internet packet routing"]);
  log("\n▶ Sable researches the question through Aeon…");
  await sable.dispatchResearch({ objective: "Answer the owner", question: "How do ant colonies find short paths to food without a central controller?", depth: 1 });
  const conv = await sable.createConversation();
  const question = "In one short paragraph: what can ant colonies teach us about designing robust computer networks?";
  log(`\n▶ OWNER: ${question}`);
  const reply = await sable.sendMessage(conv.id, question);
  log(`\n◀ SABLE:\n${wrap(reply.content, 96)}`);

  rule();
  log("Demo complete — every step above was real model reasoning, not canned output.");
}

main().catch((e) => {
  console.error("demo failed:", e);
  process.exit(1);
});
