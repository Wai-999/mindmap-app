"use client";

import type { ReactNode } from "react";
import { Check, CloudOff, TriangleAlert, WifiOff } from "lucide-react";

import { useEditorStore } from "@/store/editor-store";
import { retrySave } from "@/store/autosave";
import { downloadMapCopy } from "@/components/editor/use-save-blocked-notice";
import { cn } from "@/lib/utils";

// A small coloured dot instead of a spinner: "Unsaved changes" lasts most of every
// edit (the 800 ms debounce), and a constantly spinning icon there read as "stuck".
function Dot({ pulse = false }: { pulse?: boolean }) {
  return (
    <span aria-hidden className={cn("inline-block size-1.5 rounded-full bg-current", pulse && "animate-pulse")} />
  );
}

export function SaveStatusIndicator() {
  const saveStatus = useEditorStore((s) => s.saveStatus);
  const dirty = useEditorStore((s) => s.dirty);

  let pill: ReactNode;
  let action: ReactNode = null;

  if (saveStatus === "saving") {
    pill = <StatusPill icon={<Dot pulse />} label="Saving…" />;
  } else if (saveStatus === "offline") {
    pill = <StatusPill icon={<WifiOff className="size-3.5" />} label={dirty ? "Offline – will sync" : "Offline"} />;
  } else if (saveStatus === "blocked") {
    pill = <StatusPill icon={<TriangleAlert className="size-3.5" />} label="Not saved" className="text-destructive" />;
    action = <PillButton onClick={downloadMapCopy}>Download copy</PillButton>;
  } else if (saveStatus === "error") {
    pill = <StatusPill icon={<CloudOff className="size-3.5" />} label="Save failed" className="text-destructive" />;
    action = <PillButton onClick={() => void retrySave()}>Retry</PillButton>;
  } else if (dirty) {
    pill = <StatusPill icon={<Dot />} label="Unsaved changes" />;
  } else {
    pill = <StatusPill icon={<Check className="size-3.5" />} label="Saved" />;
  }

  // Only the text is a live region, so screen readers hear status changes without the
  // action button being re-announced each time.
  return (
    <div className="flex items-center gap-1.5">
      <div role="status" aria-live="polite">
        {pill}
      </div>
      {action}
    </div>
  );
}

function StatusPill({ icon, label, className }: { icon: ReactNode; label: string; className?: string }) {
  return (
    <div className={cn("text-muted-foreground flex items-center gap-1.5 text-xs", className)}>
      {icon}
      {label}
    </div>
  );
}

function PillButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-foreground hover:bg-accent rounded px-1.5 py-0.5 text-xs font-medium underline-offset-2 hover:underline"
    >
      {children}
    </button>
  );
}
