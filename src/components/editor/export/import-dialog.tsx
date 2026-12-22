"use client";

import { useMemo, useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { Check, FileUp, Square, Upload } from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useEditorStore } from "@/store/editor-store";
import { flushNow } from "@/store/autosave";
import { prepareImport, PREVIEW_ROWS, type PreparedImport } from "@/lib/export/import-text";
import { hasMyanmar, zawgyiTextToUnicode } from "@/lib/zawgyi";

type Preview = { ok: true; value: PreparedImport } | { ok: false; error: string };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function summary(p: PreparedImport): string {
  const parts = [p.kind === "json" ? "Backup" : "Outline", plural(p.ideas, "idea")];
  if (p.links > 0) parts.push(plural(p.links, "link"));
  if (p.skipped > 0) parts.push(`${plural(p.skipped, "line")} skipped`);
  return parts.join(" · ");
}

// Import (2b-15): paste text or choose a file — an outline in any list style
// (Markdown, Notes, Word, Burmese ၁။ numbering, check boxes) or a JSON backup — and
// see what it becomes before anything changes. "Open as a new map" is the default;
// replacing this map is one click away and stays one Undo away.
//
// Opens from its own Import button, or — controlled through `open`/`onOpenChange`
// with `showTrigger={false}` — from the dock's More menu.
export function ImportDialog({
  open: openProp,
  onOpenChange,
  showTrigger = true,
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  showTrigger?: boolean;
} = {}) {
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = (next: boolean) => {
    if (openProp === undefined) setOpenState(next);
    onOpenChange?.(next);
  };
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  // 3z: text that arrived (pasted in, or a file) in Zawgyi is converted here, before any
  // map is made — "Converted from Zawgyi · Undo" while the box still holds the result.
  const [zawgyi, setZawgyi] = useState<{ original: string; unicode: string } | null>(null);
  const latestText = useRef(text);
  latestText.current = text;
  const pasted = useRef(false);
  const replaceContent = useEditorStore((s) => s.replaceContent);
  const router = useRouter();

  const preview = useMemo<Preview | null>(() => {
    if (!text.trim()) return null;
    try {
      return { ok: true, value: prepareImport(text, fileName) };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "Couldn't read that." };
    }
  }, [text, fileName]);
  const ready = preview?.ok ? preview.value : null;

  function reset() {
    setText("");
    setFileName(null);
    setZawgyi(null);
  }

  function offerConversion(arrived: string) {
    if (!hasMyanmar(arrived)) return;
    // Now, not at the next render: once loaded, the check can finish before React renders.
    latestText.current = arrived;
    void zawgyiTextToUnicode(arrived).then((unicode) => {
      if (unicode === null || latestText.current !== arrived) return; // changed meanwhile
      setText(unicode);
      setZawgyi({ original: arrived, unicode });
    });
  }

  function keepAsItWas() {
    if (!zawgyi) return;
    setText(zawgyi.original);
    setZawgyi(null);
  }

  async function openAsNewMap() {
    if (!ready) return;
    setCreating(true);
    try {
      // This map's last edits are saved before leaving it.
      await flushNow();
      const res = await fetch("/api/mindmaps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: ready.title, content: ready.content }),
      });
      if (!res.ok) throw new Error(`Create failed (${res.status})`);
      const { id } = (await res.json()) as { id: string };
      setOpen(false);
      reset();
      toast.success(`Opened “${ready.title}” as a new map`);
      router.push(`/mindmap/${id}`);
    } catch {
      toast.error("Couldn't create the new map. Please try again.");
    } finally {
      setCreating(false);
    }
  }

  function replaceThisMap() {
    if (!ready) return;
    replaceContent(ready.content.nodes, ready.content.edges);
    toast.success("Imported — your previous canvas is one Undo away.");
    setOpen(false);
    reset();
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    void file.text().then((content) => {
      setText(content);
      setFileName(file.name);
      offerConversion(content);
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !creating && setOpen(next)}>
      {showTrigger && (
        <DialogTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 rounded-full"
            aria-label="Import"
            title="Import"
          >
            <Upload className="size-4" />
          </Button>
        </DialogTrigger>
      )}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Import</DialogTitle>
          <DialogDescription>
            Paste an outline — a Markdown or bulleted list, numbered steps, headings — or a JSON
            backup, or choose a file.
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-w-0 flex-col gap-2">
          <Textarea
            rows={8}
            aria-label="Text to import"
            placeholder={"- Main idea\n  - Sub idea\n    - [ ] A task\n      > A note"}
            value={text}
            onPaste={() => {
              pasted.current = true;
            }}
            onChange={(e) => {
              setText(e.target.value);
              // Typed or pasted text is detected by what it looks like, not a file's name.
              if (fileName) setFileName(null);
              if (pasted.current) {
                pasted.current = false;
                offerConversion(e.target.value);
              }
            }}
            className="max-h-64 font-mono text-xs"
          />
          {/* The browser's own file box says "No file chosen" again once it's read, so
              the button opens it and the chosen file's name is shown beside it. */}
          <div className="flex min-w-0 items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()}>
              <FileUp className="size-3.5" /> Choose a file…
            </Button>
            {fileName && <span className="text-muted-foreground truncate text-xs">{fileName}</span>}
            <input
              ref={fileInput}
              type="file"
              accept=".md,.markdown,.txt,.json"
              aria-label="Choose a file to import"
              onChange={handleFileChange}
              className="hidden"
            />
          </div>

          <div aria-live="polite" className="min-h-5 text-xs">
            {zawgyi && text === zawgyi.unicode && (
              <p className="text-muted-foreground mb-1 flex items-center gap-1">
                Converted from Zawgyi ·
                <button type="button" onClick={keepAsItWas} className="text-foreground underline underline-offset-4">
                  Undo
                </button>
              </p>
            )}
            {preview && !preview.ok && <p className="text-destructive">{preview.error}</p>}
            {ready && (
              <div className="bg-muted/50 flex flex-col gap-1 rounded-md border px-3 py-2">
                <p className="text-muted-foreground">{summary(ready)}</p>
                {ready.repaired > 0 && (
                  <p className="text-muted-foreground">
                    {plural(ready.repaired, "line")} that didn&apos;t fit the branches will be repaired.
                  </p>
                )}
                <ul aria-label="Preview" className="flex flex-col gap-0.5">
                  {ready.preview.map((row, i) => (
                    <li
                      key={i}
                      className="flex min-w-0 items-center gap-1"
                      style={{ paddingInlineStart: `${row.depth * 14}px` }}
                    >
                      {row.task === "done" && <Check className="size-3 shrink-0" aria-label="Done" />}
                      {row.task === "open" && <Square className="size-3 shrink-0" aria-label="To do" />}
                      <span className="truncate">{row.label}</span>
                    </li>
                  ))}
                </ul>
                {ready.ideas > PREVIEW_ROWS && (
                  <p className="text-muted-foreground">…and {plural(ready.ideas - PREVIEW_ROWS, "more idea")}</p>
                )}
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="items-center sm:justify-between">
          <Button variant="ghost" onClick={replaceThisMap} disabled={!ready || creating} title="Your current map stays one Undo away">
            Replace this map
          </Button>
          <Button onClick={() => void openAsNewMap()} disabled={!ready || creating}>
            {creating ? "Opening…" : "Open as a new map"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
