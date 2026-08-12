// Live check for cognitive doctrine Phase 1: a complex diagnostic+decision prompt should
// route to the strong model and produce structured cognition (conclusion, reasoning,
// uncertainty, a challenge to the leading view, a recommendation) — not a hedge, not a
// monologue. Run: node scripts/demo-reasoning.mjs
import { build } from "esbuild";
import { pathToFileURL } from "node:url";

async function main() {
  const out = "scripts/_mind-demo-engine.mjs";
  await build({ entryPoints: ["scripts/_mind-demo-entry.ts"], outfile: out, format: "esm", platform: "node", bundle: true });
  const E = await import(pathToFileURL(process.cwd() + "/" + out).href);

  const sable = new E.SableCore({ storage: new E.MemoryStorageAdapter(), autoDetectProvider: true, logSinks: [] });
  await sable.init();
  const conv = await sable.createConversation();

  const prompt =
    "Our web app suddenly got slow this week after we shipped a few changes. Diagnose the most likely root cause and recommend what we should investigate or fix first.";
  console.log("\n▶ OWNER:", prompt);
  const reply = await sable.sendMessage(conv.id, prompt);
  console.log("◀ SABLE:\n" + reply.content);
  console.log("\n(model: " + (reply.metadata?.model ?? "?") + ")");
}
main().catch((e) => { console.error("failed:", e); process.exit(1); });
