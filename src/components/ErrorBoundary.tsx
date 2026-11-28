import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/** Top-level crash and WebView recovery boundary styled in Stance's fight-night dark surface. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Stance ErrorBoundary caught error:', error, info);
  }

  private handleRetry = (): void => {
    const { onReset } = this.props;
    this.setState({ error: null });
    if (onReset) {
      onReset();
      return;
    }
    if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
      try {
        window.location.reload();
      } catch {
        // ignore reload failures in non-browser environments
      }
    }
  };

  render(): ReactNode {
    if (!this.state.error) return this.props.children;

    return (
      <div
        role="alert"
        className="flex min-h-dvh items-center justify-center bg-ink px-6 py-10 text-bone"
        style={{ backgroundColor: '#15120f', color: '#f4eee4' }}
      >
        <section className="w-full max-w-[400px] rounded-[28px] border border-line bg-ink-2 p-6 text-center">
          <span className="poster inline-block -rotate-3 rounded-[10px] border-[3px] border-hot px-2.5 pb-0.5 pt-1 text-lg text-hot">
            Something broke
          </span>
          <h1 className="poster mt-4 text-[44px]">Hit a snag</h1>
          <p className="mt-2 text-[15px] text-dust">
            Ur picks are safe on this device. Give it another shot.
          </p>
          <button
            type="button"
            onClick={this.handleRetry}
            className="btn btn-volt mt-6 min-h-11 w-full"
          >
            Try again
          </button>
        </section>
      </div>
    );
  }
}

export default ErrorBoundary;
