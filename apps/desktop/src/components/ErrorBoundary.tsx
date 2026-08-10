import { Component, type ReactNode } from "react";

interface State {
  error: Error | null;
}

/**
 * Top-level UI error boundary. A render crash shows a controlled Sable panel
 * instead of a white screen — the failure is isolated, never fatal-looking.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error): void {
    console.error("[sable] UI crash", error);
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <div className="crash">
          <div className="crash-card">
            <h1>◆ SABLE — INTERFACE FAULT</h1>
            <p>
              The Sable interface hit an unexpected error and stopped this view to protect your
              session. The core system is unaffected.
            </p>
            <p style={{ color: "var(--text-3)" }}>Reload the window to continue.</p>
            <pre>{this.state.error.message}</pre>
            <button
              className="btn primary"
              style={{ marginTop: 16 }}
              onClick={() => location.reload()}
            >
              Reload Sable
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
