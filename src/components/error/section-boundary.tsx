"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface SectionBoundaryProps {
  /** Shown to the user, e.g. "The canvas". */
  name: string;
  children: ReactNode;
  /** Where the fallback sits (the canvas fills its area; a panel floats). */
  fallbackClassName?: string;
  /** For overlays: a way out besides "Try again". */
  onDismiss?: () => void;
}

/**
 * Keeps a crash in one part of the editor (canvas, inspector, outline, presentation)
 * from taking down the whole page. The header, the store and autosave live outside
 * these boundaries, so edits made before the crash keep saving.
 */
export class SectionBoundary extends Component<SectionBoundaryProps, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[${this.props.name}]`, error, info.componentStack);
  }

  reset = () => this.setState({ error: null });

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div
        role="alert"
        data-section-error={this.props.name}
        className={cn(
          "bg-background flex flex-col items-center justify-center gap-3 p-6 text-center",
          this.props.fallbackClassName,
        )}
      >
        <AlertTriangle className="text-muted-foreground size-8" />
        <div>
          <p className="font-medium">{this.props.name} hit a problem</p>
          <p className="text-muted-foreground text-sm">Your map is safe and still saving.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={this.reset}>
            Try again
          </Button>
          {this.props.onDismiss && <Button onClick={this.props.onDismiss}>Close</Button>}
        </div>
      </div>
    );
  }
}
