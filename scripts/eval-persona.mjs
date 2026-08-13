// Persona-adherence eval (#25): compare how reliably each model keeps Sable's register
// (no support-desk reflexes) when given the REAL system prompt (persona + VOICE directive).
//
// Run: node scripts/eval-persona.mjs
//   Requires Ollama running with `qwen2.5:3b` and `qwen2.5:7b` pulled.
//   Set SABLE_ANTHROPIC_API_KEY to also include the cloud model in the comparison.
//
// This measures ONE thing deterministically — register adherence (the #25 regression) — not
// overall quality; naturalness and depth still need a human read. 7B is the local baseline:
// keep it as the default if it clears your bar; escalate to cloud only for harder tasks.
import { build } from "esbuild";
import { pathToFileURL } from "node:url";

async function main() {
  const out = "scripts/_persona-eval-engine.mjs";
  await build({
    entryPoints: ["scripts/_persona-eval-entry.ts"],
    outfile: out,
    format: "esm",
    platform: "node",
    bundle: true,
  });
  const E = await import(pathToFileURL(process.cwd() + "/" + out).href);

  const targets = [];
  const o3 = new E.OllamaProvider();
  o3.configure({ model: "qwen2.5:3b" });
  targets.push({ label: "local qwen2.5:3b", provider: o3 });

  const o7 = new E.OllamaProvider();
  o7.configure({ model: "qwen2.5:7b" });
  targets.push({ label: "local qwen2.5:7b (baseline)", provider: o7 });

  const key = process.env.SABLE_ANTHROPIC_API_KEY;
  if (key) {
    const cloud = new E.AnthropicProvider();
    cloud.configure({ apiKey: key });
    targets.push({ label: "cloud anthropic", provider: cloud });
  } else {
    console.log("(set SABLE_ANTHROPIC_API_KEY to include the cloud model)\n");
  }

  const reports = [];
  for (const t of targets) {
    process.stdout.write(`running ${t.label} … `);
    try {
      const r = await E.runPersonaEval(t.provider);
      reports.push({ label: t.label, r });
      console.log(`pass ${(r.passRate * 100) | 0}% · avgScore ${r.avgScore.toFixed(2)} · ${Math.round(r.avgLatencyMs)}ms/probe`);
    } catch (e) {
      console.log(`FAILED: ${e?.message ?? e}`);
    }
  }

  for (const { label, r } of reports) {
    console.log(`\n=== ${label} ===`);
    for (const p of r.probes) {
      const mark = p.result.passed ? "✓" : "✗";
      const v = p.result.violations.map((x) => x.evidence).join("; ");
      console.log(`  ${mark} [${p.id}] "${p.prompt}"${p.result.passed ? "" : `  → ${v}`}`);
      if (!p.result.passed) console.log(`      reply: ${p.response.slice(0, 140).replace(/\s+/g, " ")}`);
    }
  }
  console.log("\nHigher pass-rate = fewer support-desk lapses. Weigh it against latency/quality before changing the default.");
}

main().catch((e) => {
  console.error("failed:", e);
  process.exit(1);
});
