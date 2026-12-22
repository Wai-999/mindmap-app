"use client";

import { toast } from "sonner";
import { Download, FileJson, FileText, Globe, Image as ImageIcon, FileType } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { useEditorStore } from "@/store/editor-store";
import { captureMap, type Capture } from "@/lib/export/capture";
import { exportMapAsImage } from "@/lib/export/to-image";
import { buildWebPage } from "@/lib/export/to-html";
import { exportMapAsPdf } from "@/lib/export/to-pdf";
import { exportToJson } from "@/lib/export/to-json";
import { exportToMarkdown } from "@/lib/export/to-markdown";
import { exportToDocx } from "@/lib/export/to-docx";
import { exportToPptx } from "@/lib/export/to-pptx";
import { downloadTextFile, downloadBlob, slugifyFilename } from "@/lib/export/download";
import type { AttachmentLike } from "@/lib/mindmap/to-slides";

interface ExportMenuProps {
  // Base API path for this mindmap — needed to fetch attachments for the PPTX export
  // (image slides). The other formats only need local editor-store content.
  endpoint: string;
}

class NothingToDraw extends Error {}

/** What the "done" toast says, given what an export returned. */
export function exportedMessage(kind: string, result: Capture | void): string {
  if (result && result.scale < 1) {
    // Rounded down: a map at 99.6% must not be "saved at 100% size — too big".
    const percent = Math.max(1, Math.floor(result.scale * 100));
    return `${kind} saved at ${percent}% size — the map is too big to save at full size`;
  }
  return `${kind} saved`;
}

// Saving a picture or a document takes a moment on a big map: say so while it runs,
// and say plainly if it didn't work (2b-14).
function exporting(kind: string, run: () => Promise<Capture | null | void>) {
  const task = run().then((result) => {
    if (result === null) throw new NothingToDraw();
    return result;
  });
  toast.promise(task, {
    loading: `Saving ${kind}…`,
    success: (result: Capture | void) => exportedMessage(kind, result),
    error: (error: unknown) =>
      error instanceof NothingToDraw
        ? "Nothing to draw yet — add an idea, or switch from the outline to the map"
        : `Couldn't save the ${kind}. Please try again.`,
  });
}

// What each of the 8 formats does — shared by the menus below and the desktop app's
// Share ▸ Send a copy (3w-3). Pictures are drawn off-screen in the light theme, so the
// view on screen never moves (lib/export/capture.ts).
export function useExportActions(endpoint: string) {
  const title = useEditorStore((s) => s.title);
  const nodes = useEditorStore((s) => s.nodes);
  const edges = useEditorStore((s) => s.edges);

  const filename = slugifyFilename(title);

  function handleExportImage(format: "png" | "svg") {
    exporting(format.toUpperCase(), () => exportMapAsImage(format, filename));
  }

  function handleExportPdf() {
    exporting("PDF", () => exportMapAsPdf(filename));
  }

  function handleExportJson() {
    downloadTextFile(`${filename}.json`, exportToJson(title, { nodes, edges }), "application/json");
  }

  function handleExportMarkdown() {
    downloadTextFile(`${filename}.md`, exportToMarkdown({ nodes, edges }), "text/markdown");
  }

  function handleExportDocx() {
    exporting("Word document", async () => {
      const blob = await exportToDocx(title, { nodes, edges });
      downloadBlob(`${filename}.docx`, blob);
    });
  }

  // One .html file: a picture of the map (light theme, like every export) and the
  // outline with notes. Opens in any browser, no app needed. Without a picture (the
  // outline is showing) the page is still made, outline only.
  function handleExportWebPage() {
    exporting("web page", async () => {
      const picture = await captureMap({ format: "svg" });
      const html = buildWebPage({ title, content: { nodes, edges }, picture: picture?.dataUrl ?? null, exportedAt: new Date() });
      downloadTextFile(`${filename}.html`, html, "text/html");
    });
  }

  function handleExportPptx() {
    exporting("PowerPoint", async () => {
      const attachments = await fetch(`${endpoint}/attachments`)
        .then((res) => (res.ok ? res.json() : { attachments: [] }))
        .then((data: { attachments?: AttachmentLike[] }) => data.attachments ?? [])
        .catch(() => [] as AttachmentLike[]);
      const blob = await exportToPptx(title, { nodes, edges }, attachments);
      downloadBlob(`${filename}.pptx`, blob);
    });
  }

  return {
    png: () => handleExportImage("png"),
    svg: () => handleExportImage("svg"),
    pdf: handleExportPdf,
    docx: handleExportDocx,
    pptx: handleExportPptx,
    markdown: handleExportMarkdown,
    webPage: handleExportWebPage,
    json: handleExportJson,
  };
}

// The 8 export formats as menu items, shared by the Export menu and the dock's
// More ▸ Export submenu.
export function ExportMenuItems({ endpoint }: ExportMenuProps) {
  const run = useExportActions(endpoint);

  // Grouped by what the file is for (2b-15): a picture of the map, a document of its
  // ideas, or a full backup that imports back exactly.
  const label = "text-muted-foreground px-2 py-1 text-xs font-normal";
  return (
    <>
      <DropdownMenuGroup aria-label="Image">
        <DropdownMenuLabel className={label}>Image</DropdownMenuLabel>
        <DropdownMenuItem onClick={run.png}>
          <ImageIcon /> Export as PNG
        </DropdownMenuItem>
        <DropdownMenuItem onClick={run.svg}>
          <ImageIcon /> Export as SVG
        </DropdownMenuItem>
        <DropdownMenuItem onClick={run.pdf}>
          <FileType /> Export as PDF
        </DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup aria-label="Document">
        <DropdownMenuLabel className={label}>Document</DropdownMenuLabel>
        <DropdownMenuItem onClick={run.docx}>
          <FileText /> Export as Word (.docx)
        </DropdownMenuItem>
        <DropdownMenuItem onClick={run.pptx}>
          <FileType /> Export as PowerPoint (.pptx)
        </DropdownMenuItem>
        <DropdownMenuItem onClick={run.markdown}>
          <FileText /> Export as Markdown
        </DropdownMenuItem>
        <DropdownMenuItem onClick={run.webPage}>
          <Globe /> Export as web page (.html)
        </DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup aria-label="Backup">
        <DropdownMenuLabel className={label}>Backup</DropdownMenuLabel>
        <DropdownMenuItem onClick={run.json}>
          <FileJson /> Export as JSON
        </DropdownMenuItem>
      </DropdownMenuGroup>
    </>
  );
}

export function ExportMenu({ endpoint }: ExportMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 rounded-full"
          aria-label="Export"
          title="Export"
        >
          <Download className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center">
        <ExportMenuItems endpoint={endpoint} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
