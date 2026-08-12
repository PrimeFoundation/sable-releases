// Bundled entry for the live mind demo: re-exports the REAL core so a node script
// can drive the actual Aeon + SableCore against a live Ollama model.
export { SableCore, Aeon, OllamaProvider, OllamaEmbeddingProvider, MemoryStorageAdapter } from "../packages/core/src/index.js";
export { AEON_PERSONA } from "../packages/core/src/context/persona.js";
