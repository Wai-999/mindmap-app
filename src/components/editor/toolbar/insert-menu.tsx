"use client";

import { useRef } from "react";
import { useReactFlow, useStore } from "@xyflow/react";
import { CirclePlus, Type, StickyNote, Paperclip, Loader2, Spline, Shapes, Frame } from "lucide-react";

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
import { ShapeGrid } from "@/components/editor/toolbar/shape-grid";
import { Button } from "@/components/ui/button";
import { useEditorStore } from "@/store/editor-store";
import { computeViewportCenter } from "@/lib/mindmap/viewport-center";
import { connectSelectedWithToast } from "@/lib/mindmap/connect-selected";
import { useUploadFiles } from "@/components/editor/use-upload-files";
import { modKeyLabel } from "@/components/editor/keyboard/use-clipboard";

interface InsertMenuProps {
  endpoint: string;
}

// One entry point for every standalone-node creation action, consolidating what
// used to be a growing row of separate toolbar buttons (add idea/text/sticky
// note/file) — mirrors Freeform's own single "insert" icon, which groups its
// shape/text/note/file options behind one popover instead of a button per kind.
export function InsertMenu({ endpoint }: InsertMenuProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { uploading, placeFiles } = useUploadFiles(endpoint);
  const addRootNode = useEditorStore((s) => s.addRootNode);
  const addTextNode = useEditorStore((s) => s.addTextNode);
  const addStickyNote = useEditorStore((s) => s.addStickyNote);
  const addShapeNode = useEditorStore((s) => s.addShapeNode);
  const addFrame = useEditorStore((s) => s.addFrame);
  // A frame goes around the selected ideas, if there are any (3-3).
  const framesSelection = useEditorStore((s) => s.selectedNodeIds.length > 0);
  const canConnect = useEditorStore((s) => s.selectedNodeIds.length >= 2);
  const { getViewport } = useReactFlow();
  const paneWidth = useStore((s) => s.width);
  const paneHeight = useStore((s) => s.height);

  // Every Insert action lands its new node at the middle of whatever's currently
  // visible, instead of wherever the cursor last happened to be hovering (the
  // previous default) — reads as "insert here, in front of me" regardless of
  // where the mouse drifted before opening this menu. Computed fresh on each call
  // (not memoized) since pan/zoom can change while the menu or a file picker is open.
  function viewportCenter(): { x: number; y: number } | undefined {
    return computeViewportCenter({ width: paneWidth, height: paneHeight }, getViewport());
  }

  // Picked files land as a grid in the middle of the view (see use-upload-files.ts).
  function handleFiles(files: File[]) {
    return placeFiles(files, viewportCenter());
  }

  return (
    <>
      {/* Kept outside DropdownMenuContent so it stays mounted (and clickable via
          ref) regardless of the menu's own open/closed state. */}
      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          // Reset so picking the same file(s) twice in a row still fires onChange.
          e.target.value = "";
          if (files.length > 0) void handleFiles(files);
        }}
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 rounded-full"
            disabled={uploading}
            title="Insert"
            aria-label="Insert"
          >
            {uploading ? <Loader2 className="size-4 animate-spin" /> : <CirclePlus className="size-4" />}
          </Button>
        </DropdownMenuTrigger>
        {/* Sized to its items (not the 32px trigger) so labels and shortcuts fit on one line. */}
        {/* Not back to the Insert button on close: everything here starts typing
            into the new item, and handing focus back would end that at once — an
            empty new text box would even delete itself. */}
        <DropdownMenuContent align="center" className="w-auto" onCloseAutoFocus={(e) => e.preventDefault()}>
          <DropdownMenuItem onClick={() => addRootNode(viewportCenter())}>
            <CirclePlus /> Idea
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => addTextNode(viewportCenter())}>
            <Type /> Text
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => addStickyNote(viewportCenter())}>
            <StickyNote /> Sticky note
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Shapes /> Shapes
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="p-1.5">
              <ShapeGrid menu onSelect={(shape) => addShapeNode(shape, viewportCenter())} />
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuItem onClick={() => inputRef.current?.click()}>
            <Paperclip /> Files…
          </DropdownMenuItem>
          <DropdownMenuItem className="whitespace-nowrap" onClick={() => addFrame(viewportCenter())}>
            <Frame /> {framesSelection ? "Frame around selection" : "Frame"}
            <DropdownMenuShortcut className="pl-4 tracking-normal">
              {modKeyLabel() === "⌘" ? "⌥⌘G" : "Ctrl+Alt+G"}
            </DropdownMenuShortcut>
          </DropdownMenuItem>
          {/* Joins the selected ideas; to connect from one idea, drag its "+" instead. */}
          <DropdownMenuItem
            disabled={!canConnect}
            className="whitespace-nowrap"
            onClick={() => connectSelectedWithToast()}
          >
            <Spline /> Connection line
            <DropdownMenuShortcut className="pl-4 tracking-normal">{canConnect ? "L" : "select 2+"}</DropdownMenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
