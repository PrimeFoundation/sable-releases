import { defineConfig } from "vitest/config";

/**
 * Tests for the desktop shell's Node-side, Electron-free logic — chiefly the
 * update TRUST verifier (electron/updateVerify.ts), which must never import
 * electron so it can be exhaustively unit-tested here.
 */
export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["electron/**/*.test.ts", "src/**/*.test.ts"],
  },
});
