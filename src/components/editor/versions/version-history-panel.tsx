"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, History, Loader2 } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useEditorStore } from "@/store/editor-store";
import { changesSinceVersion, groupVersionsByDay, versionOutline } from "@/lib/mindmap/version-preview";
import type { MindmapContent } from "@/types/mindmap";

interface VersionSummary {
  id: string;
  title: string;
  createdAt: string;
}

interface VersionDetail extends VersionSummary {
  content: MindmapContent;
}

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

// Owner-only — versions are snapshotted on content saves (see lib/mindmap/versions.ts),
// not something a share-link visitor's canvas exposes.
export function VersionHistoryPanel({ mindmapId }: { mindmapId: string }) {
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState<VersionSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ version: VersionDetail; group: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const replaceContent = useEditorStore((s) => s.replaceContent);
  const setTitle = useEditorStore((s) => s.setTitle);
  const currentTitle = useEditorStore((s) => s.title);
  const currentNodes = useEditorStore((s) => s.nodes);
  const currentEdges = useEditorStore((s) => s.edges);

  useEffect(() => {
    if (!open) {
      setPreview(null);
      setError(null);
      return;
    }
    setLoading(true);
    fetch(`/api/mindmaps/${mindmapId}/versions`)
      .then((res) => (res.ok ? res.json() : { versions: [] }))
      .then((data: { versions?: VersionSummary[] }) => setVersions(data.versions ?? []))
      .finally(() => setLoading(false));
  }, [open, mindmapId]);

  const groups = useMemo(() => groupVersionsByDay(versions), [versions]);

  async function loadVersion(versionId: string): Promise<VersionDetail | null> {
    const res = await fetch(`/api/mindmaps/${mindmapId}/versions/${versionId}`);
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setError(data.error ?? "This version couldn't be loaded.");
      return null;
    }
    setError(null);
    return (await res.json()) as VersionDetail;
  }

  async function handlePreview(versionId: string, group: string) {
    setBusyId(versionId);
    try {
      const version = await loadVersion(versionId);
      if (version) setPreview({ version, group });
    } finally {
      setBusyId(null);
    }
  }

  function restore(version: VersionDetail) {
    // replaceContent commits history, so restoring is one local Undo away, and the
    // regular autosave path persists it (title included) like any other edit.
    replaceContent(version.content.nodes, version.content.edges);
    if (version.title && version.title !== useEditorStore.getState().title) setTitle(version.title);
    setOpen(false);
  }

  async function handleRestore(versionId: string) {
    setBusyId(versionId);
    try {
      const version = await loadVersion(versionId);
      if (version) restore(version);
    } finally {
      setBusyId(null);
    }
  }

  const previewChanges = useMemo(
    () => (preview ? changesSinceVersion({ nodes: currentNodes, edges: currentEdges }, preview.version.content) : null),
    [preview, currentNodes, currentEdges],
  );
  const previewOutline = useMemo(() => (preview ? versionOutline(preview.version.content) : []), [preview]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon-lg" aria-label="Version history" title="Version history">
          <History className="size-4" />
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        {preview && previewChanges ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Button variant="ghost" size="icon-sm" aria-label="Back to all versions" onClick={() => setPreview(null)}>
                  <ArrowLeft className="size-4" />
                </Button>
                {preview.group}, {timeFormat.format(new Date(preview.version.createdAt))}
              </DialogTitle>
              <DialogDescription data-testid="version-changes">
                {previewChanges.added + previewChanges.removed + previewChanges.renamed === 0
                  ? "Same ideas as now (only their places may differ)."
                  : `Since then: ${previewChanges.added} added · ${previewChanges.removed} removed · ${previewChanges.renamed} renamed`}
              </DialogDescription>
            </DialogHeader>
            {preview.version.title !== currentTitle && (
              <p className="text-sm">
                <span className="text-muted-foreground">Title then: </span>
                {preview.version.title}
              </p>
            )}
            <ul
              aria-label="Ideas in this version"
              className="bg-muted/40 max-h-72 overflow-y-auto rounded-md border px-3 py-2 text-sm"
            >
              {previewOutline.map((line) => (
                <li key={line.id} className="truncate py-0.5" style={{ paddingInlineStart: `${line.depth * 16}px` }}>
                  {line.label}
                </li>
              ))}
            </ul>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setPreview(null)}>
                Back
              </Button>
              <Button onClick={() => restore(preview.version)}>Restore this version</Button>
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Version history</DialogTitle>
              <DialogDescription>
                Saved as you work, and thinned out over time. Restoring replaces the canvas and the
                title — Undo brings the canvas back.
              </DialogDescription>
            </DialogHeader>
            {error && (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            )}
            <div className="flex max-h-96 flex-col gap-3 overflow-y-auto">
              {loading ? (
                <p className="text-muted-foreground text-sm">Loading…</p>
              ) : versions.length === 0 ? (
                <p className="text-muted-foreground text-sm">No earlier versions yet.</p>
              ) : (
                groups.map((group) => (
                  <section key={group.label} aria-label={group.label} className="flex flex-col gap-1">
                    <h3 className="text-muted-foreground px-1 text-xs font-medium">{group.label}</h3>
                    {group.items.map((version) => (
                      <div
                        key={version.id}
                        className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
                      >
                        <span className="text-muted-foreground w-16 shrink-0 tabular-nums">
                          {timeFormat.format(new Date(version.createdAt))}
                        </span>
                        <span className="min-w-0 flex-1 truncate" title={version.title}>
                          {version.title}
                        </span>
                        {busyId === version.id && <Loader2 className="size-3.5 shrink-0 animate-spin" />}
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busyId !== null}
                          onClick={() => handlePreview(version.id, group.label)}
                        >
                          Preview
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busyId !== null}
                          onClick={() => handleRestore(version.id)}
                        >
                          Restore
                        </Button>
                      </div>
                    ))}
                  </section>
                ))
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
