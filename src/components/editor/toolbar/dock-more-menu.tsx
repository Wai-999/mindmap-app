"use client";

import { useState } from "react";
import { Download, Keyboard, MoreHorizontal, Upload } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { ExportMenuItems } from "@/components/editor/export/export-menu";
import { ImportDialog } from "@/components/editor/export/import-dialog";
import { KeyboardShortcutsDialog } from "@/components/editor/toolbar/keyboard-shortcuts-dialog";

/**
 * The dock's More menu (W1.16): Export ▸ (all 7 formats), Import…, Keyboard
 * shortcuts…. The two dialogs live beside the menu, not inside it, so closing the
 * menu doesn't unmount them; "?" on the canvas still opens the shortcuts.
 */
export function DockMoreMenu({ endpoint }: { endpoint: string }) {
  const [importOpen, setImportOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 rounded-full"
            aria-label="More"
            title="More"
          >
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        {/* Focus goes to the dialog being opened, not back to this button. */}
        <DropdownMenuContent align="end" className="w-auto" onCloseAutoFocus={(e) => e.preventDefault()}>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Download /> Export
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <ExportMenuItems endpoint={endpoint} />
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuItem onSelect={() => setImportOpen(true)}>
            <Upload /> Import…
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setShortcutsOpen(true)}>
            <Keyboard /> Keyboard shortcuts…
            <DropdownMenuShortcut className="pl-4">?</DropdownMenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ImportDialog open={importOpen} onOpenChange={setImportOpen} showTrigger={false} />
      <KeyboardShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} showTrigger={false} />
    </>
  );
}
