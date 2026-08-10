import { Component, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  /** When this value changes, a caught error is cleared (e.g. navigating views). */
  resetKey?: unknown;
  /** "full" = whole-window fault screen; "inline" = a fault card inside a pane. */
  variant?: "full" | "inline";
}
interface State {
  error: Error | null;
}

/**
 * UI error boundary. A render crash shows a controlled Sable panel instead of a
 * white screen — the failure is isolated, never fatal-looking. Used at the root
 * (variant "full") and around the active view (variant "inline"), so a crash in
 * one pane leaves the nav, titlebar, and other views usable, and switching views
 * (a changed resetKey) recovers automatically without a full reload.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error): void {
    console.error("[sable] UI crash", error);
  }

  componentDidUpdate(prev: Props): void {
    // A navigation / context change clears a prior fault so the pane retries.
    if (this.state.error && prev.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children;

    if (this.props.variant === "inline") {
      return (
        <div className="crash-inline">
          <h2>◆ This view hit an error</h2>
          <p>It was isolated so the rest of Sable keeps working. Switch views, or retry.</p>
          <pre>{this.state.error.message}</pre>
          <button className="btn" onClick={() => this.setState({ error: null })}>
            Retry this view
          </button>
        </div>
      );
    }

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
          <button className="btn primary" style={{ marginTop: 16 }} onClick={() => location.reload()}>
            Reload Sable
          </button>
        </div>
      </div>
    );
  }
}
