// Quick live check: "Demonstrate your intelligence!" should now make Sable THINK,
// not misfire the calculator. Run: node scripts/demo-intelligence.mjs
import { build } from "esbuild";
import { pathToFileURL } from "node:url";

async function main() {
  const out = "scripts/_mind-demo-engine.mjs";
  await build({ entryPoints: ["scripts/_mind-demo-entry.ts"], outfile: out, format: "esm", platform: "node", bundle: true });
  const E = await import(pathToFileURL(process.cwd() + "/" + out).href);

  const sable = new E.SableCore({ storage: new E.MemoryStorageAdapter(), autoDetectProvider: true, logSinks: [] });
  await sable.init();
  const conv = await sable.createConversation();

  for (const prompt of ["Demonstrate your intelligence!", "What is 12 * (3 + 4)?"]) {
    console.log("\n▶ OWNER:", prompt);
    const reply = await sable.sendMessage(conv.id, prompt);
    console.log("◀ SABLE:", reply.content);
    const acts = reply.metadata?.toolActivity ?? [];
    if (acts.length) console.log("   tools:", acts.map((a) => `${a.tool}·${a.status}`).join(", "));
  }
}
main().catch((e) => { console.error("failed:", e); process.exit(1); });
