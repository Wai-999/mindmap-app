"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { X, Paperclip, Upload, Trash2, Minus, MoveHorizontal, MoveLeft, MoveRight } from "lucide-react";
import { useShallow } from "zustand/react/shallow";

import { useEditorStore } from "@/store/editor-store";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useUploadFiles } from "@/components/editor/use-upload-files";
import { myanmarTextProps } from "@/lib/i18n/script";
import { getLinkedNodes, type LinkedNode } from "@/lib/mindmap/tree-utils";
import { removeLinkEdgeWithUndo } from "@/lib/mindmap/delete-with-undo";
import { toggleWrap } from "@/lib/mindmap/note-format";
import { NoteMarkdown } from "@/components/editor/note/note-markdown";
import { applyNoteEdit, NoteToolbar } from "@/components/editor/note/note-toolbar";
import { isComposingKey, keyOf } from "@/components/editor/keyboard/shortcut-scope";

interface NodeInspectorPanelProps {
  // Base API path for this mindmap — /api/mindmaps/{id} for the owner, or
  // /api/shared/{token} for a share-link visitor. /attachments is appended to it.
  endpoint: string;
}

// Side panel for a single node's "content richness" fields — note, task, attachments —
// toggled open via the "i" button on mindmap-node.tsx. Rendered once per editor shell,
// not per node, reading which node is open from the store.
export function NodeInspectorPanel({ endpoint }: NodeInspectorPanelProps) {
  const nodeId = useEditorStore((s) => s.inspectorNodeId);
  const node = useEditorStore((s) => s.nodes.find((n) => n.id === s.inspectorNodeId));
  const readOnly = useEditorStore((s) => s.readOnly);
  const setInspectorNode = useEditorStore((s) => s.setInspectorNode);
  const updateNodeNote = useEditorStore((s) => s.updateNodeNote);
  const updateNodeTask = useEditorStore((s) => s.updateNodeTask);
  // Filtered from the mindmap-wide list fetched once by useFetchAttachments (see
  // components/editor/use-attachments.ts) rather than its own per-node fetch — one
  // shared source of truth, since mindmap-node.tsx's thumbnail needs the same data.
  const attachments = useEditorStore(
    useShallow((s) => s.attachments.filter((a) => a.nodeId === nodeId)),
  );
  const removeAttachmentRecord = useEditorStore((s) => s.removeAttachmentRecord);

  const [noteDraft, setNoteDraft] = useState("");
  const [previewNote, setPreviewNote] = useState(false);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const { uploading, attachFiles } = useUploadFiles(endpoint);

  useEffect(() => {
    setNoteDraft(node?.data.note ?? "");
    setPreviewNote(false);
    // Intentionally scoped to nodeId only — this should reset the draft when
    // switching which node is inspected, not on every keystroke of the note itself
    // (note is only committed back to the store on blur, see the Textarea below).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodeId]);

  if (!nodeId || !node) return null;

  async function handleDelete(attachmentId: string) {
    removeAttachmentRecord(attachmentId);
    await fetch(`${endpoint}/attachments/${attachmentId}`, { method: "DELETE" }).catch(() => undefined);
  }

  function editNote(edit: Parameters<typeof applyNoteEdit>[1]) {
    if (noteRef.current) applyNoteEdit(noteRef.current, edit, setNoteDraft);
  }

  const task = node.data.task;

  return (
    <div data-covers-canvas="right" className="bg-card absolute top-0 right-0 z-20 flex h-full w-80 flex-col border-l shadow-elev-3">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <span
          lang={myanmarTextProps(node.data.label).lang}
          className={cn("truncate text-sm font-medium", myanmarTextProps(node.data.label).className)}
        >
          {node.data.label || "Untitled idea"}
        </span>
        <Button
          variant="ghost"
          size="icon"
          className="size-7 shrink-0"
          onClick={() => setInspectorNode(null)}
          aria-label="Close inspector"
        >
          <X className="size-4" />
        </Button>
      </div>

      <div className="flex-1 space-y-6 overflow-y-auto p-4">
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground text-xs font-medium">Note</span>
            {/* Formatting while writing; on a view-only map the note just shows formatted. */}
            {!readOnly && !previewNote && <NoteToolbar textareaRef={noteRef} onEdit={editNote} />}
            {!readOnly && noteDraft && (
              <button
                type="button"
                className="text-muted-foreground ml-auto text-xs underline"
                onClick={() => setPreviewNote((v) => !v)}
              >
                {previewNote ? "Edit" : "Preview"}
              </button>
            )}
          </div>
          {readOnly || previewNote ? (
            <NoteMarkdown
              text={(readOnly ? node.data.note : noteDraft) || "*No note*"}
              className="min-h-24 rounded-md border px-3 py-2 text-sm"
            />
          ) : (
            <Textarea
              ref={noteRef}
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              onBlur={() => updateNodeNote(nodeId, noteDraft)}
              onKeyDown={(e) => {
                // Esc leaves the note (saving it, on blur); the next Esc closes the panel (2b-20).
                if (e.key === "Escape" && !isComposingKey(e.nativeEvent)) {
                  e.currentTarget.blur();
                  return;
                }
                // ⌘B / ⌘I (Ctrl on Windows), on any keyboard layout.
                if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || isComposingKey(e.nativeEvent)) return;
                const key = keyOf(e.nativeEvent);
                if (key !== "b" && key !== "i") return;
                e.preventDefault();
                const ta = e.currentTarget;
                editNote(toggleWrap(ta.value, ta.selectionStart, ta.selectionEnd, key === "b" ? "**" : "*", key === "b" ? "bold" : "italic"));
              }}
              placeholder="Add a note — Markdown, tables, $$ maths $$…"
              className="min-h-24 text-sm"
            />
          )}
        </section>

        <section className="space-y-2">
          <span className="text-muted-foreground text-xs font-medium">Task</span>
          <div className="flex items-center gap-2">
            <Switch
              checked={task?.done ?? false}
              disabled={readOnly}
              onCheckedChange={(done) => updateNodeTask(nodeId, { ...task, done })}
            />
            <span className="text-sm">{task?.done ? "Done" : "Not started"}</span>
          </div>
          {task ? (
            <div className="flex items-center gap-2">
              <Input
                type="date"
                disabled={readOnly}
                value={task.dueDate ?? ""}
                onChange={(e) =>
                  updateNodeTask(nodeId, { ...task, dueDate: e.target.value || undefined })
                }
                className="h-8 text-xs"
              />
              <Select
                value={task.priority ?? "none"}
                disabled={readOnly}
                onValueChange={(v) =>
                  updateNodeTask(nodeId, {
                    ...task,
                    priority: v === "none" ? undefined : (v as "low" | "medium" | "high"),
                  })
                }
              >
                <SelectTrigger className="h-8 w-full text-xs">
                  <SelectValue placeholder="Priority" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No priority</SelectItem>
                  <SelectItem value="low">Low</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="high">High</SelectItem>
                </SelectContent>
              </Select>
            </div>
          ) : (
            !readOnly && (
              <Button variant="outline" size="sm" onClick={() => updateNodeTask(nodeId, { done: false })}>
                Add due date / priority
              </Button>
            )
          )}
        </section>

        <section className="space-y-2">
          <span className="text-muted-foreground text-xs font-medium">Attachments</span>
          <ul className="space-y-1">
            {attachments.map((a) => (
              <li
                key={a.id}
                className="flex items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-xs"
              >
                <a
                  href={a.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-w-0 items-center gap-1.5 truncate hover:underline"
                >
                  <Paperclip className="size-3 shrink-0" />
                  <span className="truncate">{a.name}</span>
                </a>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => handleDelete(a.id)}
                    aria-label={`Remove ${a.name}`}
                  >
                    <Trash2 className="text-muted-foreground hover:text-destructive size-3" />
                  </button>
                )}
              </li>
            ))}
            {attachments.length === 0 && (
              <li className="text-muted-foreground text-xs">No attachments yet</li>
            )}
          </ul>
          {!readOnly && (
            <label
              className={cn(
                "text-muted-foreground hover:bg-accent flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed py-2 text-xs",
                uploading && "pointer-events-none opacity-50",
              )}
            >
              <Upload className="size-3.5" />
              {uploading ? "Uploading…" : "Upload file"}
              <input
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = "";
                  if (files.length > 0) void attachFiles(nodeId, files);
                }}
              />
            </label>
          )}
        </section>

        <ConnectionsSection nodeId={nodeId} readOnly={readOnly} />
      </div>
    </div>
  );
}

function arrowOf(link: LinkedNode) {
  if (link.pointsToOther && link.pointsToThis) return { Icon: MoveHorizontal, words: "Both ways:" };
  if (link.pointsToOther) return { Icon: MoveRight, words: "Points to" };
  if (link.pointsToThis) return { Icon: MoveLeft, words: "Points here from" };
  return { Icon: Minus, words: "Linked to" };
}

// The ideas this one is joined to by link lines (2b-3). Click one to go to it (the
// panel stays on this idea, so you can visit each in turn); × removes that link, with
// Undo. Hidden when there are none.
function ConnectionsSection({ nodeId, readOnly }: { nodeId: string; readOnly: boolean }) {
  const edges = useEditorStore((s) => s.edges);
  const nodes = useEditorStore((s) => s.nodes);
  const revealNode = useEditorStore((s) => s.revealNode);
  const links = useMemo(() => getLinkedNodes(edges, nodeId), [edges, nodeId]);
  const labelOf = useMemo(() => new Map(nodes.map((n) => [n.id, n.data.label])), [nodes]);

  if (links.length === 0) return null;

  return (
    <section className="space-y-2">
      <span className="text-muted-foreground text-xs font-medium">Connected to ({links.length})</span>
      <ul className="space-y-1">
        {links.map((link) => {
          const name = labelOf.get(link.nodeId) || "Untitled idea";
          const { Icon, words } = arrowOf(link);
          const script = myanmarTextProps(name);
          return (
            <li key={link.edgeId} className="flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs">
              <Icon aria-hidden className="text-muted-foreground size-3 shrink-0" />
              <button
                type="button"
                onClick={() => revealNode(link.nodeId)}
                title={`Go to “${name}”`}
                className="min-w-0 flex-1 truncate text-left hover:underline"
              >
                <span className="sr-only">{words} </span>
                <span lang={script.lang} className={script.className}>
                  {name}
                </span>
                {link.label && <span className="text-muted-foreground"> · {link.label}</span>}
              </button>
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => removeLinkEdgeWithUndo(link.edgeId)}
                  aria-label={`Remove the connection to “${name}”`}
                  className="text-muted-foreground hover:text-destructive shrink-0"
                >
                  <X className="size-3" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
