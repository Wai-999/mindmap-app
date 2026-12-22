import { Brain, SearchX, Trash2 } from "lucide-react";

export function EmptyState({ variant }: { variant?: "deleted" | "nothing-found" } = {}) {
  if (variant === "nothing-found") {
    return (
      <div className="flex flex-col items-center justify-center gap-4 rounded-xl border border-dashed py-24 text-center">
        <div className="bg-muted flex size-14 items-center justify-center rounded-full">
          <SearchX className="text-muted-foreground size-7" />
        </div>
        <div>
          <p className="font-medium">No maps match</p>
          <p className="text-muted-foreground text-sm">Try other words, or fewer tags.</p>
        </div>
      </div>
    );
  }
  if (variant === "deleted") {
    return (
      <div className="flex flex-col items-center justify-center gap-4 rounded-xl border border-dashed py-24 text-center">
        <div className="bg-muted flex size-14 items-center justify-center rounded-full">
          <Trash2 className="text-muted-foreground size-7" />
        </div>
        <p className="font-medium">Nothing in Recently deleted</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center justify-center gap-4 rounded-xl border border-dashed py-24 text-center">
      <div className="bg-muted flex size-14 items-center justify-center rounded-full">
        <Brain className="text-muted-foreground size-7" />
      </div>
      <div>
        <p className="font-medium">No mindmaps yet</p>
        <p className="text-muted-foreground text-sm">Start mapping your first idea above.</p>
      </div>
    </div>
  );
}
