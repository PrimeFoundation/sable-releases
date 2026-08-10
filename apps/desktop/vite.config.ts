import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import electron from "vite-plugin-electron/simple";
import { fileURLToPath } from "node:url";

const alias = {
  "@sable/core": fileURLToPath(new URL("../../packages/core/src/index.ts", import.meta.url)),
  "@sable/shared": fileURLToPath(new URL("../../packages/shared/src/index.ts", import.meta.url)),
};

export default defineConfig({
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
        vite: { build: { outDir: "dist-electron", rollupOptions: { external: ["electron"] } } },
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
