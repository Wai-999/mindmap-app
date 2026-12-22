"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Merge, MoreHorizontal, Pencil, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { isComposingKey } from "@/components/editor/keyboard/shortcut-scope";
import { useTagFilter } from "@/components/dashboard/use-tag-filter";
import type { TagSummary } from "@/types/mindmap";

const maps = (n: number) => (n === 1 ? "1 map" : `${n} maps`);

type Ask = { kind: "merge"; from: TagSummary; into: TagSummary } | { kind: "delete"; tag: TagSummary };

/**
 * Manage tags (from the Tags menu or the sidebar): rename a tag in place, merge it
 * into another (its maps get that tag; it goes), or delete it (it comes off its maps;
 * the maps stay). Renaming to a name another tag has offers to merge the two.
 */
export function ManageTagsDialog({
  tags,
  open,
  onOpenChange,
}: {
  tags: TagSummary[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const { drop } = useTagFilter();
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [ask, setAsk] = useState<Ask | null>(null);
  const [busy, setBusy] = useState(false);
  // What the confirm shows: the question asked last, kept while it fades out.
  const lastAsk = useRef<Ask | null>(null);
  if (ask) lastAsk.current = ask;
  const shown = ask ?? lastAsk.current;

  async function rename(tag: TagSummary) {
    const name = draft.normalize("NFC").trim();
    setRenamingId(null);
    if (!name || name === tag.name) return;
    const res = await fetch(`/api/tags/${tag.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (res.status === 409) {
      const { tag: other } = (await res.json().catch(() => ({}))) as { tag?: TagSummary };
      const into = other && tags.find((t) => t.id === other.id);
      if (into) setAsk({ kind: "merge", from: tag, into });
      else toast.error("A tag with that name already exists.");
      return;
    }
    if (!res.ok) {
      toast.error("Couldn't rename the tag.");
      return;
    }
    router.refresh();
  }

  async function confirm() {
    if (!ask) return;
    setBusy(true);
    try {
      if (ask.kind === "merge") {
        const res = await fetch(`/api/tags/${ask.from.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mergeInto: ask.into.id }),
        });
        if (!res.ok) throw new Error(`Merge failed (${res.status})`);
        drop(ask.from.id);
        toast(`Merged “${ask.from.name}” into “${ask.into.name}”`);
      } else {
        const res = await fetch(`/api/tags/${ask.tag.id}`, { method: "DELETE" });
        if (!res.ok) throw new Error(`Delete failed (${res.status})`);
        drop(ask.tag.id);
        toast(`Deleted the tag “${ask.tag.name}”`);
      }
      router.refresh();
    } catch {
      toast.error(ask.kind === "merge" ? "Couldn't merge the tags." : "Couldn't delete the tag.");
    } finally {
      setBusy(false);
      setAsk(null);
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          className="sm:max-w-md"
          // Escape while renaming leaves the name field, not the dialog (the dialog hears
          // Escape first, on the document, before the field does).
          onEscapeKeyDown={(e) => {
            if (renamingId !== null) e.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>Manage tags</DialogTitle>
            <DialogDescription>Rename, merge or delete tags. Maps are never deleted here.</DialogDescription>
          </DialogHeader>
          {tags.length === 0 ? (
            <p className="text-muted-foreground py-6 text-center text-sm">No tags yet — add one from a map&apos;s ⋯ menu.</p>
          ) : (
            <ul aria-label="Tags" className="-mx-2 max-h-80 overflow-y-auto">
              {tags.map((tag) => (
                <li key={tag.id} className="group flex items-center gap-2 rounded-md px-2 py-1 hover:bg-accent/50">
                  {renamingId === tag.id ? (
                    <Input
                      autoFocus
                      aria-label={`New name for ${tag.name}`}
                      value={draft}
                      maxLength={50}
                      onChange={(e) => setDraft(e.target.value)}
                      onBlur={() => void rename(tag)}
                      onKeyDown={(e) => {
                        if (isComposingKey(e.nativeEvent)) return;
                        if (e.key === "Enter") e.currentTarget.blur();
                        if (e.key === "Escape") setRenamingId(null);
                      }}
                      className="h-7 flex-1 text-sm"
                    />
                  ) : (
                    <button
                      type="button"
                      title="Rename"
                      onClick={() => {
                        setDraft(tag.name);
                        setRenamingId(tag.id);
                      }}
                      className="min-w-0 flex-1 truncate py-1 text-left text-sm"
                    >
                      {tag.name}
                    </button>
                  )}
                  <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{maps(tag.count ?? 0)}</span>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="size-7 shrink-0" aria-label={`${tag.name} actions`}>
                        <MoreHorizontal className="size-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onSelect={() => {
                          setDraft(tag.name);
                          setRenamingId(tag.id);
                        }}
                      >
                        <Pencil /> Rename
                      </DropdownMenuItem>
                      {tags.length > 1 && (
                        <DropdownMenuSub>
                          <DropdownMenuSubTrigger>
                            <Merge className="text-muted-foreground mr-2 size-4" /> Merge into
                          </DropdownMenuSubTrigger>
                          <DropdownMenuSubContent className="max-h-64 overflow-y-auto">
                            {tags
                              .filter((t) => t.id !== tag.id)
                              .map((into) => (
                                <DropdownMenuItem key={into.id} onSelect={() => setAsk({ kind: "merge", from: tag, into })}>
                                  {into.name}
                                </DropdownMenuItem>
                              ))}
                          </DropdownMenuSubContent>
                        </DropdownMenuSub>
                      )}
                      <DropdownMenuItem variant="destructive" onSelect={() => setAsk({ kind: "delete", tag })}>
                        <Trash2 /> Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={ask !== null} onOpenChange={(o) => !o && !busy && setAsk(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {shown?.kind === "merge"
                ? `Merge “${shown.from.name}” into “${shown.into.name}”?`
                : shown?.kind === "delete"
                  ? `Delete the tag “${shown.tag.name}”?`
                  : ""}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {shown?.kind === "merge"
                ? `${maps(shown.from.count ?? 0)} tagged “${shown.from.name}” will be tagged “${shown.into.name}”, and “${shown.from.name}” goes.`
                : shown?.kind === "delete"
                  ? `It comes off ${maps(shown.tag.count ?? 0)}. The maps aren't deleted.`
                  : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant={shown?.kind === "delete" ? "destructive" : "default"}
              disabled={busy}
              onClick={(e) => {
                e.preventDefault(); // stays open until it's done
                void confirm();
              }}
            >
              {shown?.kind === "merge" ? "Merge" : "Delete tag"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
