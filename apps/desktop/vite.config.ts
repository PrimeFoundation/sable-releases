import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import electron from "vite-plugin-electron/simple";
import { fileURLToPath } from "node:url";

const alias = {
  "@sable/core": fileURLToPath(new URL("../../packages/core/src/index.ts", import.meta.url)),
  "@sable/shared": fileURLToPath(new URL("../../packages/shared/src/index.ts", import.meta.url)),
};

export default defineConfig({
  // Pin the dev server to a fixed port. The renderer's origin (http://localhost:5173)
  // is the storage key for the owner's identity — localStorage is per-origin. If the
  // port drifts (5173 → 5174 → … when a stale process holds the port), the origin
  // changes and the app "forgets" the owner. strictPort makes Vite fail loudly on a
  // busy port instead of silently drifting, so ownership persists across relaunches.
  server: { port: 5173, strictPort: true },
  resolve: {
    alias,
    // The renderer is sandboxed (no Node). Force browser resolution so deps like
    // transformers.js load their browser build (fetch/WebGPU), not the Node one
    // (which does `require('fs')` and crashes in the sandbox).
    conditions: ["browser", "module", "import", "default"],
  },
  plugins: [
    react(),
    electron({
      main: {
        entry: "electron/main.ts",
        // pdfjs-dist + the Discord libs are loaded from node_modules at runtime
        // (not bundled) — they run in the Node main process. discord.js/discord-rpc
        // are dynamically imported only when the owner has configured Discord.
        vite: {
          build: {
            outDir: "dist-electron",
            // onnxruntime-node is a NATIVE module (loads a .node binding) and
            // kokoro-js/@huggingface/transformers pull it in — they must run from
            // node_modules in the Node main process, never be bundled. Unpacked
            // from the asar via electron-builder asarUnpack (see package.json).
            rollupOptions: {
              external: [
                "electron",
                /^pdfjs-dist/, /^discord\.js/, /^@discordjs\//, /^@xhayper\//, /^@mozilla\/readability/, /^linkedom/,
                "onnxruntime-node", "kokoro-js", /^@huggingface\/transformers/,
              ],
            },
          },
        },
      },
      preload: {
        input: "electron/preload.ts",
        vite: {
          build: {
            outDir: "dist-electron",
            rollupOptions: {
              external: ["electron"],
              // Emit CommonJS with a .cjs extension. A ".mjs" preload is loaded as
              // an ES module, where `require` is undefined — the preload would
              // throw and window.sableNative would never be exposed. .cjs is the
              // reliable format for an Electron preload.
              output: { format: "cjs", entryFileNames: "preload.cjs" },
            },
          },
        },
      },
    }),
    // NOTE: vite-plugin-electron-renderer intentionally omitted — it forces Node
    // module resolution in the renderer, which breaks browser-only deps. Our
    // renderer uses no Node built-ins.
  ],
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
