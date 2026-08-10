import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import electron from "vite-plugin-electron/simple";
import renderer from "vite-plugin-electron-renderer";
import { fileURLToPath } from "node:url";

const alias = {
  "@sable/core": fileURLToPath(new URL("../../packages/core/src/index.ts", import.meta.url)),
  "@sable/shared": fileURLToPath(new URL("../../packages/shared/src/index.ts", import.meta.url)),
};

export default defineConfig({
  resolve: { alias },
  plugins: [
    react(),
    electron({
      main: {
        entry: "electron/main.ts",
        vite: { build: { outDir: "dist-electron", rollupOptions: { external: ["electron"] } } },
      },
      preload: {
        input: "electron/preload.ts",
        vite: { build: { outDir: "dist-electron", rollupOptions: { external: ["electron"] } } },
      },
    }),
    renderer(),
  ],
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
