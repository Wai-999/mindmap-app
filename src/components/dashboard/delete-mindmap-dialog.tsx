"use client";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { TRASH_RETENTION_DAYS } from "@/lib/mindmap/trash-days";

interface DeleteMindmapDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  onConfirm: () => void;
  /** Removing it from Recently Deleted for good, rather than moving it there. */
  permanent?: boolean;
}

export function DeleteMindmapDialog({
  open,
  onOpenChange,
  title,
  onConfirm,
  permanent = false,
}: DeleteMindmapDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {permanent ? <>Delete &ldquo;{title}&rdquo; for good?</> : <>Delete &ldquo;{title}&rdquo;?</>}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {permanent
              ? "The map, its versions and its files are removed and can't be brought back."
              : `It moves to Recently deleted, where you can restore it for ${TRASH_RETENTION_DAYS} days. Its share links stop working while it's there.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={onConfirm}
          >
            {permanent ? "Delete for good" : "Delete"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
