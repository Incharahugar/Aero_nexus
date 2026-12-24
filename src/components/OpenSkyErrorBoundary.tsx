import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface OpenSkyErrorBoundaryProps {
  children: ReactNode;
}

interface OpenSkyErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

/**
 * Isolates unexpected runtime errors inside the OpenSky integration UI so
 * the rest of AeroNexus (Dashboard, Flights, Disruptions, Detection Engine)
 * continues operating normally.
 */
export class OpenSkyErrorBoundary extends Component<
  OpenSkyErrorBoundaryProps,
  OpenSkyErrorBoundaryState
> {
  state: OpenSkyErrorBoundaryState = {
    hasError: false,
    errorMessage: null,
  };

  static getDerivedStateFromError(error: Error): OpenSkyErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected error in OpenSky panel.',
    };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Intentionally omit raw error/stack dumps containing potential environment details.
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: null });
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-5 py-5 text-xs text-red-900"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-red-900">
                OpenSky module encountered a runtime error
              </h3>
              <p className="leading-relaxed text-red-800">
                The OpenSky integration panel was safely isolated to keep the rest of AeroNexus running normally. Flights, Disruption Engine, and all other modules remain available.
              </p>
              {this.state.errorMessage && (
                <p className="font-mono text-[11px] text-red-700">
                  {this.state.errorMessage}
                </p>
              )}
              <button
                type="button"
                onClick={this.handleReset}
                className="inline-flex items-center gap-1.5 rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-100"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reload OpenSky Panel
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
