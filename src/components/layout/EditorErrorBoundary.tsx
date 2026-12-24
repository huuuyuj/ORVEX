import React from 'react';
import { AlertTriangle, Download, RotateCcw } from 'lucide-react';

interface EditorErrorBoundaryProps {
  scope: string;
  children: React.ReactNode;
  onExportEmergencyScene?: () => void;
  compact?: boolean;
}

interface EditorErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class EditorErrorBoundary extends React.Component<
  EditorErrorBoundaryProps,
  EditorErrorBoundaryState
> {
  constructor(props: EditorErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): EditorErrorBoundaryState {
    const message = error instanceof Error ? error.message : String(error ?? 'Unexpected error');
    return { hasError: true, message };
  }

  componentDidCatch(error: unknown): void {
    // Keep error visible inside panel boundary instead of crashing the whole editor.
    void error;
  }

  private handleReload = () => {
    this.setState({ hasError: false, message: '' });
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { scope, onExportEmergencyScene, compact } = this.props;
    return (
      <div
        role="alert"
        data-testid={`error-boundary-${scope.toLowerCase().replace(/\s+/g, '-')}`}
        className={`flex flex-col items-center justify-center w-full h-full bg-zinc-950 text-zinc-100 border border-white/10 ${
          compact ? 'p-4 gap-2.5' : 'p-8 gap-4 min-h-[240px]'
        }`}
      >
        <div className="flex items-center gap-2 text-amber-400">
          <AlertTriangle className={compact ? 'w-4 h-4' : 'w-6 h-6'} />
          <span className={`${compact ? 'text-xs' : 'text-sm'} font-semibold tracking-tight`}>
            {scope} encountered a runtime error
          </span>
        </div>
        <p className="max-w-lg text-center text-xs font-mono text-zinc-400 break-words bg-zinc-900/90 border border-white/10 rounded px-3 py-2">
          {this.state.message || 'Unknown rendering or state error.'}
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={this.handleReload}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reload {scope}
          </button>
          {onExportEmergencyScene && (
            <button
              type="button"
              onClick={onExportEmergencyScene}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-white/10 text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Save Emergency Scene JSON
            </button>
          )}
        </div>
      </div>
    );
  }
}
