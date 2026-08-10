// Bundled entry for the live self-repair demo: re-exports the real engine so a
// node script can drive the actual SelfModifier + Deployer + git backend.
export { SelfModifier, Deployer, PermissionManager, EventBus, extractReferences, primarySuspects } from "../packages/core/src/index.js";
export * as mutate from "../apps/desktop/electron/mutate.js";
