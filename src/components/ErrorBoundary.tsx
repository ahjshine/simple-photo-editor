import React from 'react';
import { createLogger } from '../engine/logger';

const log = createLogger('ErrorBoundary');

type ErrorBoundaryProps = {
  children: React.ReactNode;
};

type ErrorBoundaryState = {
  error: Error | null;
};

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    log.error('Unhandled React render error', {
      error,
      componentStack: info.componentStack ?? '',
    });
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleDismiss = () => {
    this.setState({ error: null });
  };

  render(): React.ReactNode {
    if (!this.state.error) {
      return this.props.children;
    }
    return (
      <main className="error-boundary" role="alert">
        <div className="error-boundary-card">
          <h1>Something went wrong</h1>
          <p>
            The editor hit an unexpected error. Your imported library photos remain stored locally
            in this browser.
          </p>
          <p className="error-boundary-detail">{this.state.error.message}</p>
          <div className="error-boundary-actions">
            <button type="button" className="btn btn-primary" onClick={this.handleReload}>
              Reload editor
            </button>
            <button type="button" className="btn" onClick={this.handleDismiss}>
              Try to continue
            </button>
          </div>
        </div>
      </main>
    );
  }
}
