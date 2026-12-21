"use client";

import { useReactFlow } from "@xyflow/react";
import { Download, FileJson, FileText, Globe, Image as ImageIcon, FileType } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { useEditorStore } from "@/store/editor-store";
import { captureCanvas, exportCanvasAsImage } from "@/lib/export/to-image";
import { buildWebPage } from "@/lib/export/to-html";
import { exportCanvasAsPdf } from "@/lib/export/to-pdf";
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

// The 8 export formats as menu items, shared by the Export menu and the dock's
// More ▸ Export submenu.
export function ExportMenuItems({ endpoint }: ExportMenuProps) {
  const title = useEditorStore((s) => s.title);
  const nodes = useEditorStore((s) => s.nodes);
  const edges = useEditorStore((s) => s.edges);
  const reactFlowInstance = useReactFlow();

  const filename = slugifyFilename(title);

  async function handleExportImage(format: "png" | "svg") {
    await exportCanvasAsImage(reactFlowInstance, format, filename);
  }

  async function handleExportPdf() {
    await exportCanvasAsPdf(reactFlowInstance, filename);
  }

  function handleExportJson() {
    downloadTextFile(`${filename}.json`, exportToJson(title, { nodes, edges }), "application/json");
  }

  function handleExportMarkdown() {
    downloadTextFile(`${filename}.md`, exportToMarkdown({ nodes, edges }), "text/markdown");
  }

  async function handleExportDocx() {
    const blob = await exportToDocx(title, { nodes, edges });
    downloadBlob(`${filename}.docx`, blob);
  }

  // One .html file: a picture of the map (in the current theme's colours) and the
  // outline with notes. Opens in any browser, no app needed.
  async function handleExportWebPage() {
    const background = getComputedStyle(document.body).backgroundColor || "#ffffff";
    const picture = await captureCanvas(reactFlowInstance, "svg", background);
    const html = buildWebPage({ title, content: { nodes, edges }, picture, exportedAt: new Date() });
    downloadTextFile(`${filename}.html`, html, "text/html");
  }

  async function handleExportPptx() {
    const attachments = await fetch(`${endpoint}/attachments`)
      .then((res) => (res.ok ? res.json() : { attachments: [] }))
      .then((data: { attachments?: AttachmentLike[] }) => data.attachments ?? [])
      .catch(() => [] as AttachmentLike[]);
    const blob = await exportToPptx(title, { nodes, edges }, attachments);
    downloadBlob(`${filename}.pptx`, blob);
  }

  return (
    <>
      <DropdownMenuItem onClick={() => handleExportImage("png")}>
        <ImageIcon /> Export as PNG
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => handleExportImage("svg")}>
        <ImageIcon /> Export as SVG
      </DropdownMenuItem>
      <DropdownMenuItem onClick={handleExportPdf}>
        <FileType /> Export as PDF
      </DropdownMenuItem>
      <DropdownMenuItem onClick={handleExportJson}>
        <FileJson /> Export as JSON
      </DropdownMenuItem>
      <DropdownMenuItem onClick={handleExportMarkdown}>
        <FileText /> Export as Markdown
      </DropdownMenuItem>
      <DropdownMenuItem onClick={handleExportDocx}>
        <FileText /> Export as Word (.docx)
      </DropdownMenuItem>
      <DropdownMenuItem onClick={handleExportPptx}>
        <FileType /> Export as PowerPoint (.pptx)
      </DropdownMenuItem>
      <DropdownMenuItem onClick={handleExportWebPage}>
        <Globe /> Export as web page (.html)
      </DropdownMenuItem>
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
