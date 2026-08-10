import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import "./styles/global.css";

// Last-resort safety net: log async failures instead of letting them surface as
// uncaught noise. A rejected promise or stray error should never take the app
// down — the UI keeps running; the detail goes to the console for diagnosis.
window.addEventListener("unhandledrejection", (e) => {
  console.error("[sable] unhandled rejection:", e.reason);
});
window.addEventListener("error", (e) => {
  console.error("[sable] uncaught error:", e.error ?? e.message);
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
