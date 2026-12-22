"use client";

import { Fragment, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useReactFlow } from "@xyflow/react";
import { toast } from "sonner";
import {
  AlignStartVertical,
  BringToFront,
  CirclePlus,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Focus,
  GitBranch,
  Info,
  Link2,
  Lock,
  LockOpen,
  Maximize,
  Paintbrush,
  PaintRoller,
  Pencil,
  Plus,
  Scissors,
  SendToBack,
  Spline,
  SquareDashedMousePointer,
  StickyNote,
  Shrink,
  Trash2,
  Type,
  Unlink,
} from "lucide-react";
import { canFitToText } from "@/lib/mindmap/node-style";

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { useEditorStore } from "@/store/editor-store";
import {
  altModKeyLabel,
  clipboardFromMenu,
  copyStyleWithToast,
  duplicateSelectionWithFiles,
  modKeyLabel,
  pasteFromMenu,
  pasteStyleWithToast,
  shiftKeyLabel,
} from "@/components/editor/keyboard/use-clipboard";
import { connectSelectedWithToast } from "@/lib/mindmap/connect-selected";
import { ARRANGE_GROUPS, useShowingSelectedCount } from "@/components/editor/toolbar/arrange-menu";
import { deleteNodesOnlyWithUndo, deleteNodeWithUndo, deleteSelectedWithUndo } from "@/lib/mindmap/delete-with-undo";
import { shortLabel } from "@/lib/mindmap/node-label";
import { isHierarchyEdge } from "@/lib/mindmap/tree-utils";
import { motionMs } from "@/lib/motion";
import { bringToFront, isLocked, sendToBack } from "@/lib/mindmap/layers";
import { isFrame } from "@/lib/mindmap/frames";

// Right-click menus on the canvas (2b-4): an idea, a selection of several, or empty
// canvas. Every entry is an action the app already has (toolbar, idea menu, keys),
// gathered where the pointer is — no new buttons. A link keeps its own menu (see
// mindmap-edge); typing in a text box keeps the system's Cut/Copy/Paste menu.

export type MenuTarget =
  | { kind: "idea"; id: string }
  | { kind: "selection"; count: number }
  | { kind: "canvas"; at: { x: number; y: number } };

// Text you can type in: its own (system) menu.
const EDITABLE = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";
// Controls with their own job (zoom buttons, minimap, toolbars): no canvas menu there.
const CHROME = ".react-flow__panel, [data-editor-chrome], [role=toolbar], [role=dialog]";

/**
 * What a right-click at `el` is about, or null for "no canvas menu here". An idea in
 * a selection of several means the whole selection.
 */
export function resolveMenuTarget(
  el: Element,
  selectedIds: string[],
  at: { x: number; y: number },
): MenuTarget | null {
  const node = el.closest(".react-flow__node[data-id]");
  if (node) {
    const id = node.getAttribute("data-id")!;
    if (selectedIds.length > 1 && selectedIds.includes(id)) return { kind: "selection", count: selectedIds.length };
    return { kind: "idea", id };
  }
  if (el.closest(".react-flow__nodesselection") && selectedIds.length > 1) {
    return { kind: "selection", count: selectedIds.length };
  }
  if (el.closest(CHROME)) return null;
  return { kind: "canvas", at };
}

export function CanvasContextMenu({ endpoint, children }: { endpoint: string | undefined; children: ReactNode }) {
  const [target, setTarget] = useState<MenuTarget | null>(null);
  // Set in the same event that opens the menu (state would only show it next render).
  const chosen = useRef<MenuTarget | null>(null);
  // Where a finger last pressed: a long press opens the menu with no contextmenu event.
  const lastTouch = useRef<{ x: number; y: number } | null>(null);
  const { screenToFlowPosition } = useReactFlow();

  function choose(el: Element, clientX: number, clientY: number): MenuTarget | null {
    const s = useEditorStore.getState();
    const next = resolveMenuTarget(el, s.selectedNodeIds, screenToFlowPosition({ x: clientX, y: clientY }));
    if (next?.kind === "idea" && !(s.selectedNodeIds.length === 1 && s.selectedNodeIds[0] === next.id)) s.selectNode(next.id);
    chosen.current = next;
    setTarget(next);
    return next;
  }

  // Runs before the menu opens (same event): decide what it's for, or stop it.
  function handleContextMenu(e: MouseEvent) {
    const s = useEditorStore.getState();
    // Picking what to link to: a right-click calls that off rather than opening a menu.
    if (s.connectFromId) {
      e.preventDefault();
      s.cancelConnecting();
      return;
    }
    // Neither this menu nor the browser's on toolbars and controls.
    if (!choose(e.target as Element, e.clientX, e.clientY)) e.preventDefault();
  }

  function handleOpenChange(open: boolean) {
    if (!open) {
      chosen.current = null;
      setTarget(null);
      return;
    }
    if (chosen.current || !lastTouch.current) return;
    const { x, y } = lastTouch.current;
    const el = document.elementFromPoint(x, y);
    if (el && !el.closest(EDITABLE)) choose(el, x, y);
  }

  return (
    <ContextMenu modal={false} onOpenChange={handleOpenChange}>
      <ContextMenuTrigger
        asChild
        // Text boxes keep the system menu: the event stops here, so the menu never
        // hears of it, and nothing prevents the default.
        onContextMenuCapture={(e) => {
          if ((e.target as Element).closest(EDITABLE)) e.stopPropagation();
        }}
        onContextMenu={handleContextMenu}
        onPointerDownCapture={(e) => {
          lastTouch.current = e.pointerType === "mouse" ? null : { x: e.clientX, y: e.clientY };
        }}
      >
        <div className="h-full w-full">{children}</div>
      </ContextMenuTrigger>
      {target && (
        // Focus isn't handed back to the canvas on close: several entries start typing
        // into a new idea, and taking focus back would end that at once.
        <ContextMenuContent className="w-56" onCloseAutoFocus={(e) => e.preventDefault()}>
          {target.kind === "idea" && <IdeaItems id={target.id} endpoint={endpoint} />}
          {target.kind === "selection" && <SelectionItems count={target.count} endpoint={endpoint} />}
          {target.kind === "canvas" && <CanvasItems at={target.at} endpoint={endpoint} />}
        </ContextMenuContent>
      )}
    </ContextMenu>
  );
}

function Shortcut({ children }: { children: ReactNode }) {
  return <ContextMenuShortcut>{children}</ContextMenuShortcut>;
}

function ClipboardItems({
  endpoint,
  readOnly,
  paste,
  cut = true,
}: {
  endpoint: string | undefined;
  readOnly: boolean;
  paste: boolean;
  cut?: boolean;
}) {
  const mod = modKeyLabel();
  return (
    <>
      {!readOnly && cut && (
        <ContextMenuItem onSelect={() => clipboardFromMenu("cut")}>
          <Scissors /> Cut <Shortcut>{mod}X</Shortcut>
        </ContextMenuItem>
      )}
      <ContextMenuItem onSelect={() => clipboardFromMenu("copy")}>
        <Copy /> Copy <Shortcut>{mod}C</Shortcut>
      </ContextMenuItem>
      {!readOnly && paste && endpoint && (
        <ContextMenuItem onSelect={() => void pasteFromMenu(endpoint)}>
          <ClipboardPaste /> Paste <Shortcut>{mod}V</Shortcut>
        </ContextMenuItem>
      )}
      {!readOnly && endpoint && (
        <ContextMenuItem onSelect={() => duplicateSelectionWithFiles(endpoint)}>
          <CopyPlus /> Duplicate <Shortcut>{mod}D</Shortcut>
        </ContextMenuItem>
      )}
    </>
  );
}

// Copy Style / Paste Style (2b-11). Paste style shows greyed until a look is copied.
function StyleItems({ copy }: { copy: boolean }) {
  const copied = useEditorStore((s) => s.copiedStyle !== null);
  const keys = altModKeyLabel();
  return (
    <>
      <ContextMenuSeparator />
      {copy && (
        <ContextMenuItem onSelect={() => copyStyleWithToast()}>
          <Paintbrush /> Copy style <Shortcut>{keys}C</Shortcut>
        </ContextMenuItem>
      )}
      <ContextMenuItem disabled={!copied} onSelect={() => pasteStyleWithToast()}>
        <PaintRoller /> Paste style <Shortcut>{keys}V</Shortcut>
      </ContextMenuItem>
    </>
  );
}

// Lock and layers (3-1), for the idea or the selection under the pointer. Bring to
// front / Send to back show greyed when the ideas already are.
function LockAndLayerItems({ ids }: { ids: string[] }) {
  const allLocked = useEditorStore((s) => {
    const chosen = new Set(ids);
    const nodes = s.nodes.filter((n) => chosen.has(n.id));
    return nodes.length > 0 && nodes.every(isLocked);
  });
  const canFront = useEditorStore((s) => bringToFront(s.nodes, ids) !== null);
  const canBack = useEditorStore((s) => sendToBack(s.nodes, ids) !== null);
  const store = useEditorStore.getState;
  return (
    <>
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => store().setLocked(ids, !allLocked)}>
        {allLocked ? (
          <>
            <LockOpen /> Unlock
          </>
        ) : (
          <>
            <Lock /> Lock
          </>
        )}
      </ContextMenuItem>
      <ContextMenuItem disabled={!canFront} onSelect={() => store().bringToFront(ids)}>
        <BringToFront /> Bring to front
      </ContextMenuItem>
      <ContextMenuItem disabled={!canBack} onSelect={() => store().sendToBack(ids)}>
        <SendToBack /> Send to back
      </ContextMenuItem>
    </>
  );
}

// A frame's menu (3-3): it's a region, not an idea — no branches, lines, layers or
// details; deleting it leaves the ideas in it where they are.
function FrameItems({ id, endpoint }: { id: string; endpoint: string | undefined }) {
  const node = useEditorStore((s) => s.nodes.find((n) => n.id === id));
  const readOnly = useEditorStore((s) => s.readOnly);
  if (!node) return null;
  const store = useEditorStore.getState;
  const locked = isLocked(node);
  return (
    <>
      <ContextMenuLabel>{shortLabel(node, 32)}</ContextMenuLabel>
      {!readOnly && (
        <ContextMenuItem onSelect={() => store().setEditingNode(id)}>
          <Pencil /> Rename <Shortcut>F2</Shortcut>
        </ContextMenuItem>
      )}
      <ContextMenuSeparator />
      <ClipboardItems endpoint={endpoint} readOnly={readOnly} paste={false} cut={!locked} />
      {!readOnly && <StyleItems copy />}
      {!readOnly && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => store().setLocked([id], !locked)}>
            {locked ? (
              <>
                <LockOpen /> Unlock
              </>
            ) : (
              <>
                <Lock /> Lock
              </>
            )}
          </ContextMenuItem>
        </>
      )}
      {!readOnly && !locked && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem variant="destructive" onSelect={() => deleteNodeWithUndo(id)}>
            <Trash2 /> Delete frame <Shortcut>Del</Shortcut>
          </ContextMenuItem>
        </>
      )}
    </>
  );
}

function IdeaItems({ id, endpoint }: { id: string; endpoint: string | undefined }) {
  const node = useEditorStore((s) => s.nodes.find((n) => n.id === id));
  const readOnly = useEditorStore((s) => s.readOnly);
  const hasParent = useEditorStore((s) => s.edges.some((e) => e.target === id && isHierarchyEdge(e)));
  const hasChildren = useEditorStore((s) => s.edges.some((e) => e.source === id && isHierarchyEdge(e)));
  if (!node) return null;
  if (isFrame(node)) return <FrameItems id={id} endpoint={endpoint} />;
  const store = useEditorStore.getState;
  const mod = modKeyLabel();
  // A locked idea can't be resized or deleted: those entries wait until it's unlocked.
  const locked = isLocked(node);

  return (
    <>
      <ContextMenuLabel>{shortLabel(node, 32)}</ContextMenuLabel>
      {!readOnly && (
        <>
          <ContextMenuItem onSelect={() => store().addChildNode(id)}>
            <Plus /> Add child <Shortcut>Tab</Shortcut>
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => store().addSiblingNode(id)}>
            <GitBranch /> Add sibling <Shortcut>Enter</Shortcut>
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => store().startConnecting(id)}>
            <Link2 /> Connect to… <Shortcut>L</Shortcut>
          </ContextMenuItem>
        </>
      )}
      <ContextMenuItem onSelect={() => store().setFocusedNode(id)}>
        <Focus /> Focus on branch
      </ContextMenuItem>
      {!readOnly && hasParent && (
        <ContextMenuItem
          onSelect={() => {
            if (store().detachFromParent(id))
              toast("Detached — it's a main idea now", {
                action: { label: "Undo", onClick: () => useEditorStore.getState().undo() },
              });
          }}
        >
          <Unlink /> Detach from parent
        </ContextMenuItem>
      )}
      {!readOnly && !locked && canFitToText(node) && (
        <ContextMenuItem onSelect={() => store().fitNodeToText(id)}>
          <Shrink /> Fit to text
        </ContextMenuItem>
      )}
      <ContextMenuSeparator />
      <ClipboardItems endpoint={endpoint} readOnly={readOnly} paste cut={!locked} />
      {!readOnly && <StyleItems copy />}
      {!readOnly && <LockAndLayerItems ids={[id]} />}
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => store().setInspectorNode(id)}>
        <Info /> Details
      </ContextMenuItem>
      {!readOnly && !locked && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem variant="destructive" onSelect={() => deleteNodeWithUndo(id)}>
            <Trash2 /> Delete <Shortcut>Del</Shortcut>
          </ContextMenuItem>
          {hasChildren && (
            <ContextMenuItem variant="destructive" onSelect={() => deleteNodesOnlyWithUndo([id])}>
              <Trash2 /> Delete, keep its ideas <Shortcut>{mod}Del</Shortcut>
            </ContextMenuItem>
          )}
        </>
      )}
    </>
  );
}

function SelectionItems({ count, endpoint }: { count: number; endpoint: string | undefined }) {
  const readOnly = useEditorStore((s) => s.readOnly);
  const selectedIds = useEditorStore((s) => s.selectedNodeIds);
  return (
    <>
      <ContextMenuLabel>{count} ideas selected</ContextMenuLabel>
      {!readOnly && (
        <ContextMenuItem onSelect={() => connectSelectedWithToast()}>
          <Spline /> Connect selected <Shortcut>L</Shortcut>
        </ContextMenuItem>
      )}
      {!readOnly && <ArrangeSubmenu />}
      <ClipboardItems endpoint={endpoint} readOnly={readOnly} paste={false} />
      {!readOnly && <StyleItems copy={false} />}
      {!readOnly && <LockAndLayerItems ids={selectedIds} />}
      {!readOnly && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem variant="destructive" onSelect={() => deleteSelectedWithUndo()}>
            <Trash2 /> Delete selected <Shortcut>Del</Shortcut>
          </ContextMenuItem>
        </>
      )}
    </>
  );
}

// Arrange ▸ (2b-10): the dock's Arrange choices, for the selection under the pointer.
function ArrangeSubmenu() {
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger>
        <AlignStartVertical /> Arrange
      </ContextMenuSubTrigger>
      <ContextMenuSubContent>
        <ArrangeSubmenuItems />
      </ContextMenuSubContent>
    </ContextMenuSub>
  );
}

function ArrangeSubmenuItems() {
  const count = useShowingSelectedCount();
  return ARRANGE_GROUPS.map((group, i) => (
    <Fragment key={i}>
      {i > 0 && <ContextMenuSeparator />}
      {group.map(({ label, icon: Icon, needs, run }) => (
        <ContextMenuItem key={label} disabled={count < needs} onSelect={run}>
          <Icon /> {label}
        </ContextMenuItem>
      ))}
    </Fragment>
  ));
}

function CanvasItems({ at, endpoint }: { at: { x: number; y: number }; endpoint: string | undefined }) {
  const readOnly = useEditorStore((s) => s.readOnly);
  const { fitView } = useReactFlow();
  const store = useEditorStore.getState;
  const mod = modKeyLabel();

  return (
    <>
      {!readOnly && (
        <>
          <ContextMenuItem onSelect={() => store().addRootNode(at)}>
            <CirclePlus /> New idea here
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => store().addTextNode(at)}>
            <Type /> Text here
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => store().addStickyNote(at)}>
            <StickyNote /> Sticky note here
          </ContextMenuItem>
          {endpoint && (
            <ContextMenuItem onSelect={() => void pasteFromMenu(endpoint, at)}>
              <ClipboardPaste /> Paste here <Shortcut>{mod}V</Shortcut>
            </ContextMenuItem>
          )}
          <ContextMenuSeparator />
        </>
      )}
      <ContextMenuItem onSelect={() => store().selectAll()}>
        <SquareDashedMousePointer /> Select all <Shortcut>{mod}A</Shortcut>
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => void fitView({ duration: motionMs(300), padding: 0.2 })}>
        <Maximize /> Fit to content <Shortcut>{shiftKeyLabel()}1</Shortcut>
      </ContextMenuItem>
    </>
  );
}
