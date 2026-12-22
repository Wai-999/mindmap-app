"use client";

import { useCallback, useEffect, useState } from "react";
import { Share2, Loader2 } from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ShareLinkRow } from "@/components/editor/share/share-link-row";
import { EXPIRY_CHOICES, expiryDays, type ExpiryChoice } from "@/lib/share/link-expiry";
import type { ShareLinkSummary, SharePermission } from "@/types/share";

type ListState = "loading" | "error" | "ready";

export function ShareDialog({ mindmapId }: { mindmapId: string }) {
  const [open, setOpen] = useState(false);
  const [links, setLinks] = useState<ShareLinkSummary[]>([]);
  const [listState, setListState] = useState<ListState>("loading");
  const [creating, setCreating] = useState(false);
  const [permission, setPermission] = useState<SharePermission>("VIEW");
  const [expiry, setExpiry] = useState<ExpiryChoice>("never");
  // Links turned off while the dialog is open: their row stays, with Undo, until it closes.
  const [offIds, setOffIds] = useState<ReadonlySet<string>>(new Set());
  const base = `/api/mindmaps/${mindmapId}/share`;

  const load = useCallback(async () => {
    setListState("loading");
    try {
      const res = await fetch(base);
      if (!res.ok) throw new Error(String(res.status));
      setLinks((await res.json()) as ShareLinkSummary[]);
      setOffIds(new Set());
      setListState("ready");
    } catch {
      setListState("error");
    }
  }, [base]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  async function handleCreate() {
    setCreating(true);
    try {
      const res = await fetch(base, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ permission, expiresInDays: expiryDays(expiry) }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const link = (await res.json()) as ShareLinkSummary;
      setLinks((prev) => [link, ...prev]);
    } catch {
      toast.error("Couldn't make a link. Please try again.");
    } finally {
      setCreating(false);
    }
  }

  async function patchLink(linkId: string, body: { permission?: SharePermission; revoke?: boolean }) {
    try {
      const res = await fetch(`${base}/${linkId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  // Shown changed at once; put back, with a word, if the server didn't take it.
  async function handlePermissionChange(link: ShareLinkSummary, next: SharePermission) {
    setLinks((prev) => prev.map((l) => (l.id === link.id ? { ...l, permission: next } : l)));
    if (!(await patchLink(link.id, { permission: next }))) {
      setLinks((prev) => prev.map((l) => (l.id === link.id ? { ...l, permission: link.permission } : l)));
      toast.error("Couldn't change that link. Please try again.");
    }
  }

  // Turned off, not deleted — and Undo sits in its row, not in a toast: the open dialog
  // takes every click outside it, so a toast's button couldn't be pressed (3w-3).
  async function handleRevoke(link: ShareLinkSummary) {
    markOff(link.id, true);
    if (!(await patchLink(link.id, { revoke: true }))) {
      markOff(link.id, false);
      toast.error("Couldn't turn that link off. Please try again.");
    }
  }

  async function handleUndo(link: ShareLinkSummary) {
    markOff(link.id, false);
    if (!(await patchLink(link.id, { revoke: false }))) {
      markOff(link.id, true);
      toast.error("Couldn't turn that link back on. Please try again.");
    }
  }

  function markOff(id: string, off: boolean) {
    setOffIds((prev) => {
      const next = new Set(prev);
      if (off) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Share2 className="size-4" />
          Share
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Share this mindmap</DialogTitle>
          <DialogDescription>
            Anyone with the link can open it — no account required.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <Select value={permission} onValueChange={(v) => setPermission(v as SharePermission)}>
              <SelectTrigger className="flex-1" aria-label="What the new link allows">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="VIEW">Can view</SelectItem>
                <SelectItem value="EDIT">Can edit</SelectItem>
              </SelectContent>
            </Select>
            <Select value={expiry} onValueChange={(v) => setExpiry(v as ExpiryChoice)}>
              <SelectTrigger className="flex-1" aria-label="When the new link stops working">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EXPIRY_CHOICES.map((c) => (
                  <SelectItem key={c.value} value={c.value}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button onClick={handleCreate} disabled={creating}>
            {creating && <Loader2 className="size-4 animate-spin" />}
            Create link
          </Button>
        </div>

        <div className="flex flex-col gap-2">
          {listState === "loading" ? (
            <p className="text-muted-foreground text-sm">Loading…</p>
          ) : listState === "error" ? (
            <div className="flex items-center justify-between gap-2 text-sm" role="alert">
              <span className="text-muted-foreground">Couldn’t load this map’s links.</span>
              <Button variant="outline" size="sm" onClick={() => void load()}>
                Retry
              </Button>
            </div>
          ) : links.length === 0 ? (
            <p className="text-muted-foreground text-sm">No active share links yet.</p>
          ) : (
            links.map((link) =>
              offIds.has(link.id) ? (
                <div
                  key={link.id}
                  className="flex items-center justify-between gap-2 rounded-md border border-dashed px-3 py-1.5 text-sm"
                  data-testid="share-link-off"
                >
                  <span className="text-muted-foreground">Link turned off — it no longer opens this map.</span>
                  <Button variant="ghost" size="sm" onClick={() => void handleUndo(link)}>
                    Undo
                  </Button>
                </div>
              ) : (
                <ShareLinkRow
                  key={link.id}
                  link={link}
                  onPermissionChange={(next) => void handlePermissionChange(link, next)}
                  onRevoke={() => void handleRevoke(link)}
                />
              ),
            )
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
