"use client";

import { FileJson, FileType, Globe, Image as ImageIcon, Share2 } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { useExportActions } from "@/components/editor/export/export-menu";

// The desktop app's Share (3w-3). A share link there would point at this computer's own
// private server, which nobody else can open — so Share saves a copy to send instead.
export function SendCopyMenu({ endpoint }: { endpoint: string }) {
  const run = useExportActions(endpoint);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          <Share2 className="size-4" />
          Share
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel className="font-medium">Send a copy</DropdownMenuLabel>
        <p className="text-muted-foreground px-2 pb-2 text-xs">
          Live share links are a web-app feature. Save a file here and send it any way you like.
        </p>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={run.pdf}>
          <FileType /> PDF — to read or print
        </DropdownMenuItem>
        <DropdownMenuItem onClick={run.png}>
          <ImageIcon /> Picture (PNG)
        </DropdownMenuItem>
        <DropdownMenuItem onClick={run.webPage}>
          <Globe /> Web page — opens in any browser
        </DropdownMenuItem>
        <DropdownMenuItem onClick={run.json}>
          <FileJson /> Mindmap file (JSON) — to import
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
