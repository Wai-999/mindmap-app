"use client";

import { useState } from "react";
import { MoreVertical, RotateCcw, Trash2 } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { DeleteMindmapDialog } from "@/components/dashboard/delete-mindmap-dialog";
import type { MindmapSummary } from "@/types/mindmap";

// The menu on a card in Recently deleted: bring it back, or remove it for good.
export function DeletedCardMenu({
  mindmap,
  onRestore,
  onDeleteForever,
}: {
  mindmap: MindmapSummary;
  onRestore: (id: string) => void;
  onDeleteForever: (id: string) => void;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="secondary" size="icon" className="size-8 shadow-elev-1" aria-label="Deleted map actions">
            <MoreVertical className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => onRestore(mindmap.id)}>
            <RotateCcw /> Restore
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirmOpen(true)}>
            <Trash2 /> Delete for good
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <DeleteMindmapDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={mindmap.title}
        permanent
        onConfirm={() => onDeleteForever(mindmap.id)}
      />
    </>
  );
}
