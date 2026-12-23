"use client";

import { memo, useEffect, useRef, useState } from "react";
import { Handle, Position, NodeResizeControl, useConnection, type NodeProps, type OnResize, type OnResizeEnd, type OnResizeStart } from "@xyflow/react";
import { StickyNote, ImageIcon, File as FileIcon } from "lucide-react";

import type { MindmapNode as MindmapNodeType, NodeSize } from "@/types/mindmap";
import { useEditorStore } from "@/store/editor-store";
import { replaceInSavedLabel } from "@/components/editor/zawgyi-ideas";
import { inkColor } from "@/lib/mindmap/color";
import { isBlack } from "@/lib/mindmap/defaults";
import { attachmentsByNode, descendantCount, hierarchyIndex, nodeById } from "@/lib/mindmap/graph-index";
import { useRemoteSelectors } from "@/components/editor/collab/use-remote-selectors";
import { consumeEditClickPoint } from "@/lib/mindmap/canvas-cursor";
import {
  boldPatch,
  dynamicFontSize,
  effectiveFontSize,
  LABEL_ALIGN_CLASS,
  labelAlign,
  labelFontSize,
  labelWeightClass,
  readableTextColor,
  resizeTextMode,
  SIZE_IMAGE_WIDTH,
} from "@/lib/mindmap/node-style";
import { cn } from "@/lib/utils";
import { myanmarTextProps } from "@/lib/i18n/script";
import { useFitFontSize } from "@/components/editor/nodes/use-fit-font-size";
import { EditableLabel } from "@/components/editor/nodes/editable-label";
import { FrameNode } from "@/components/editor/nodes/frame-node";
import { useResizeText } from "@/components/editor/nodes/use-resize-text";
import { deleteNodeWithUndo } from "@/lib/mindmap/delete-with-undo";
import { getPrimaryFanSide } from "@/lib/mindmap/edge-docking";
import { getBranchTaskTallies, type TaskTally } from "@/lib/mindmap/tasks";
import { BranchTaskTally, TaskCheck } from "@/components/editor/nodes/task-check";
import {
  ALL_DIRECTIONS,
  CollapseToggle,
  InfoButton,
  LockBadge,
  SideAddButtons,
  directionOfPosition,
  useNodeHover,
  type AddDirection,
} from "@/components/editor/nodes/node-chrome";
import {
  POLYGON_SHAPES,
  SHAPE_ASPECT,
  SHAPE_DEFAULT_WIDTH,
  SHAPE_POINTS,
  SHAPE_SAFE_ZONE,
  toKnownShape,
} from "@/lib/mindmap/shapes";


// A freshly-focused contentEditable places its caret at the browser's own default
// spot (typically the very start), ignoring wherever the double-click that opened
// editing actually landed — jarring when editing the middle of a longer label.
// Reproduces the click here instead, once the element is actually focused and
// consumeEditClickPoint has a point to give (nothing to do for a keyboard-triggered
// edit, e.g. Enter on a selected node, which never recorded one). Both APIs are
// declared non-optional in this project's lib.dom.d.ts, but no engine ships both —
// Chromium/WebKit have caretRangeFromPoint, Firefox has the standards-track
// caretPositionFromPoint — hence the runtime `typeof` checks rather than trusting
// the types.
export function placeCaretAtEnd(el: HTMLElement) {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}

// A double-click that lands beside the text (a note's empty paper, a card's
// padding) puts the caret at the end — where you'd carry on typing — rather than
// wherever focus() happens to leave it (the start).
function placeCaretAtClickPoint(el: HTMLElement) {
  const point = consumeEditClickPoint();
  if (!point) return;

  const selection = window.getSelection();
  if (!selection) return;

  if (typeof document.caretRangeFromPoint === "function") {
    const range = document.caretRangeFromPoint(point.x, point.y);
    if (!range || !el.contains(range.startContainer)) return placeCaretAtEnd(el);
    selection.removeAllRanges();
    selection.addRange(range);
  } else if (typeof document.caretPositionFromPoint === "function") {
    const pos = document.caretPositionFromPoint(point.x, point.y);
    if (!pos || !el.contains(pos.offsetNode)) return placeCaretAtEnd(el);
    const range = document.createRange();
    range.setStart(pos.offsetNode, pos.offset);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
  }
}

// One invisible ~10px strip per side, together covering the node's whole border.
// Inline styles (not classes) because they must override React Flow's default handle
// CSS (6px dot, 50% offset, translate centering) property-for-property.
const STRIP_BASE: React.CSSProperties = {
  position: "absolute",
  transform: "none",
  borderRadius: 0,
  background: "transparent",
  border: "none",
  cursor: "crosshair",
};

const HANDLE_STRIPS: { id: string; position: Position; style: React.CSSProperties }[] = [
  { id: "top", position: Position.Top, style: { ...STRIP_BASE, top: -5, left: 0, width: "100%", height: 10 } },
  { id: "bottom", position: Position.Bottom, style: { ...STRIP_BASE, bottom: -5, top: "auto", left: 0, width: "100%", height: 10 } },
  { id: "left", position: Position.Left, style: { ...STRIP_BASE, left: -5, top: 0, width: 10, height: "100%" } },
  { id: "right", position: Position.Right, style: { ...STRIP_BASE, right: -5, left: "auto", top: 0, width: 10, height: "100%" } },
];

/**
 * The whole-node drop target shown on every other node while a connection is being
 * dragged, plus the ring that marks the one under the pointer. React Flow can't
 * report the hovered node for this handle (it only knows handles it has measured,
 * and this one exists only during the drag), so the ring follows the pointer
 * itself. Mounted fresh for each drag, so the hover state never goes stale.
 */
// Shown on the idea a dragged idea would join if let go now (2a-8).
function MoveHereRing() {
  return (
    <div aria-hidden data-move-here className="pointer-events-none absolute -inset-1.5 z-20 rounded-2xl ring-2 ring-primary">
      <span className="bg-primary text-primary-foreground shadow-elev-2 absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium">
        Move here
      </span>
    </div>
  );
}

function ConnectionDropTarget() {
  const [hovered, setHovered] = useState(false);
  return (
    <>
      {hovered && (
        <div
          aria-hidden
          data-drop-target
          className="ring-primary pointer-events-none absolute -inset-1.5 z-20 rounded-2xl ring-2"
        />
      )}
      <Handle
        type="target"
        id="drop"
        position={Position.Left}
        isConnectableStart={false}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        style={{
          position: "absolute",
          inset: 0,
          transform: "none",
          width: "100%",
          height: "100%",
          borderRadius: 12,
          background: "transparent",
          border: "none",
          zIndex: 10,
        }}
      />
    </>
  );
}

const CORNER_POSITIONS = ["top-left", "top-right", "bottom-left", "bottom-right"] as const;

// How a selected idea with no border of its own to recolour (a text box) shows it's
// selected: a 2px primary outline, 2px out from the text.
export const SELECTION_OUTLINE = "outline-2 outline-offset-2 outline-primary";

// A node resizes only from its 4 corners — no separate top/bottom/left/right edge
// handles (NodeResizer renders all 8 by default) — so a drag always scales both
// dimensions from one point, never stretches just width or just height in
// isolation. Handles stay invisible (opacity 0, not unmounted) the same way the
// old NodeResizer-based ones did: dragging still works from these exact hit areas,
// just without a square cluttering a node that isn't being resized right now — the
// node's own border already shows selection.
//
// Invisible and corner-only is what was asked for on 4 Jul 2026 ("remove these
// square icons that show resizable, but left function"; "constraint the resizable
// drag place just at 4 conners") — keep it that way unless that changes. The
// diagonal resize cursors (nwse/nesw) come from React Flow's own stylesheet for
// these corner controls (checked in the browser for W1.15), so hovering a corner
// still says "you can resize here" without drawing anything.
function CornerResizeHandles({
  color,
  minWidth,
  minHeight,
  keepAspectRatio,
  onResizeStart,
  onResize,
  onResizeEnd,
}: {
  color: string;
  minWidth: number;
  minHeight: number;
  keepAspectRatio?: boolean;
  onResizeStart: OnResizeStart | (() => void);
  onResize?: OnResize;
  onResizeEnd?: OnResizeEnd;
}) {
  return (
    <>
      {CORNER_POSITIONS.map((position) => (
        <NodeResizeControl
          key={position}
          position={position}
          color={color}
          minWidth={minWidth}
          minHeight={minHeight}
          keepAspectRatio={keepAspectRatio}
          onResizeStart={onResizeStart}
          onResize={onResize}
          onResizeEnd={onResizeEnd}
          style={{ width: 12, height: 12, zIndex: 20, opacity: 0, background: "transparent", border: "none" }}
        />
      ))}
    </>
  );
}

// Three idea sizes scale the label text, the card's width bounds, and its padding
// together, so a node reads as visually bigger/smaller without any change to tree or
// link behavior. "medium" is the original look (unchanged from before sizes existed).
const SIZE_TEXT: Record<NodeSize, string> = { small: "text-xs", medium: "text-sm", large: "text-lg" };
const SIZE_WIDTH: Record<NodeSize, string> = {
  small: "min-w-[90px] max-w-[220px]",
  medium: "min-w-[120px] max-w-[280px]",
  large: "min-w-[170px] max-w-[400px]",
};
const SIZE_PAD: Record<NodeSize, string> = { small: "px-3 py-1.5", medium: "px-4 py-2.5", large: "px-5 py-3.5" };
// Rendered display width (px) of a standalone image node at each size — height is
// derived from the image's own aspect ratio (object-contain, capped max-height).

// This idea's own record, from the map's shared index (2b-19): every idea reads ~20 of
// its details on each change to the map, so each read must not search the whole map.
function ownNode(s: { nodes: MindmapNodeType[] }, id: string): MindmapNodeType | undefined {
  return nodeById(s.nodes).get(id);
}

function MindmapNodeImpl({ id, dragging }: NodeProps<MindmapNodeType>) {
  // Selection is driven entirely by our own store (selectedNodeId), not React Flow's
  // internal node.selected flag — store actions like addChildNode change selection
  // programmatically without going through RF's click handling, so RF's own flag
  // would drift out of sync (see nodesSelectable={false} on the canvas).
  // Selection is a set now (multi-select via marquee / Cmd-click) — a node is
  // "selected" if it's anywhere in it. `.includes` returns a primitive boolean, so no
  // useShallow guard is needed.
  const selected = useEditorStore((s) => s.selectedNodeIds.includes(id));
  const label = useEditorStore((s) => ownNode(s, id)?.data.label ?? "");
  const myanmar = myanmarTextProps(label);
  // The colour as stored (a note's paper), and as drawn thin: dot, outline, ring.
  const storedColor = useEditorStore((s) => ownNode(s, id)?.data.color);
  const color = inkColor(storedColor);
  const collapsed = useEditorStore((s) => ownNode(s, id)?.data.collapsed ?? false);
  // An unknown shape (from a newer version) draws as rounded but stays in the data.
  const shape = toKnownShape(useEditorStore((s) => ownNode(s, id)?.data.shape));
  const size = useEditorStore((s) => ownNode(s, id)?.data.size ?? "medium");
  // Set only once the user adjusts it via NodeTextSizePicker — takes priority over
  // both the size preset and dynamicFontSize's box-driven calc below, in every
  // render branch that shows the label as real (scalable) text.
  const explicitFontSize = useEditorStore((s) => ownNode(s, id)?.data.fontSize);
  // A text box's own text colour (absent = the theme's); see textColor in the schema.
  const textColorOverride = useEditorStore((s) => ownNode(s, id)?.data.textColor);
  const icon = useEditorStore((s) => ownNode(s, id)?.data.icon);
  const imageOnly = useEditorStore((s) => ownNode(s, id)?.data.imageOnly ?? false);
  const fileOnly = useEditorStore((s) => ownNode(s, id)?.data.fileOnly ?? false);
  const textOnly = useEditorStore((s) => ownNode(s, id)?.data.textOnly ?? false);
  const sticky = useEditorStore((s) => ownNode(s, id)?.data.sticky ?? false);
  // Locked (3-1): no resize corners; a lock badge beside (i) that unlocks.
  const locked = useEditorStore((s) => ownNode(s, id)?.data.locked ?? false);
  // Bold and alignment (2b-7): absent keeps each kind's own look.
  const bold = useEditorStore((s) => ownNode(s, id)?.data.bold);
  const align = useEditorStore((s) => ownNode(s, id)?.data.align);
  const weightClass = labelWeightClass({ bold });
  // Explicit dimensions once an image node has been manually resized (the corner
  // handles below write these top-level props via onNodesChange). Undefined until
  // first resize — the node is content-sized (image at its preset width) up to
  // that point.
  const explicitWidth = useEditorStore((s) => ownNode(s, id)?.width);
  const explicitHeight = useEditorStore((s) => ownNode(s, id)?.height);
  // What labelFontSize needs: the one rule for "what size is this label drawn at",
  // shared with the text-size control (W1.14).
  const sizeInput = {
    data: { fontSize: explicitFontSize, size, sticky, label },
    width: explicitWidth,
    height: explicitHeight,
  };
  const note = useEditorStore((s) => ownNode(s, id)?.data.note);
  const task = useEditorStore((s) => ownNode(s, id)?.data.task);
  // First image attachment only — a small cover thumbnail, not a gallery, matching
  // the note/task indicators' "presence, not full content" treatment. The full list
  // (with the rest, if any) stays in the inspector panel.
  const imageUrl = useEditorStore(
    (s) => attachmentsByNode(s.attachments).firstImage.get(id)?.url,
  );
  // A fileOnly node's own (non-image) upload — just its size, to show alongside
  // the filename already carried in the node's label.
  const fileSize = useEditorStore((s) => attachmentsByNode(s.attachments).first.get(id)?.size);
  const childCount = useEditorStore((s) => hierarchyIndex(s.edges).childrenOf.get(id)?.length ?? 0);
  const hiddenDescendantCount = useEditorStore((s) =>
    collapsed ? descendantCount(hierarchyIndex(s.edges), id) : 0,
  );
  // A folded branch's tasks, done/total/overdue, from one pass over the map (2b-12) —
  // as a string so the node only re-renders when its own numbers change.
  const tallyKey = useEditorStore((s) => {
    if (!collapsed) return "";
    const t = getBranchTaskTallies(s.nodes, s.edges).get(id);
    return t && t.total > 0 ? `${t.done}/${t.total}/${t.overdue}` : "";
  });
  const branchTally: TaskTally | null = tallyKey
    ? (([done, total, overdue]) => ({ done, total, overdue }))(tallyKey.split("/").map(Number))
    : null;
  const isEditing = useEditorStore((s) => s.editingNodeId === id);
  // The side this node's child branches leave from (the "knot"), where its collapse
  // chevron sits — a primitive (Position string or null), from a memoised map.
  const knotPosition = useEditorStore((s) => getPrimaryFanSide(s.nodes, s.edges, id));
  const { hovered, hoverProps } = useNodeHover(id);
  // Remote collaborators (if any) who currently have this node selected — [] in
  // solo mode. Only the first is rendered as a ring (with their name in its title,
  // so it isn't just an anonymous color once more than one collaborator is
  // active); simultaneous multi-user selection of the same node is rare enough
  // that stacking several rings isn't worth the extra visual complexity.
  const remoteSelectors = useRemoteSelectors(id);
  const remoteSelectorTitle = remoteSelectors[0] ? `Selected by ${remoteSelectors[0].name}` : undefined;
  // This node's part in a connection drag, if one is in progress: "source" (it
  // started here) or "target" (any other node). Every target turns its whole body
  // into a drop target for the duration, so a link can end anywhere on it.
  const connectionRole = useConnection((c) =>
    !c.inProgress ? null : c.fromNode?.id === id ? "source" : "target",
  );
  const isConnectionTarget = connectionRole === "target";
  // A dragged idea's centre is over this one: dropping makes it a child here.
  const isDropTarget = useEditorStore((s) => s.dropTargetId === id);

  const readOnly = useEditorStore((s) => s.readOnly);
  const setEditingNode = useEditorStore((s) => s.setEditingNode);
  const setInspectorNode = useEditorStore((s) => s.setInspectorNode);
  const updateNodeLabel = useEditorStore((s) => s.updateNodeLabel);
  const toggleCollapsed = useEditorStore((s) => s.toggleCollapsed);
  const commitBeforeDrag = useEditorStore((s) => s.commitBeforeDrag);
  const addDirectionalNode = useEditorStore((s) => s.addDirectionalNode);

  const editableRef = useRef<HTMLDivElement>(null);
  // A sticky note re-fits and re-aligns its text while it's typed, so it follows
  // the live text during an edit (null = use the committed label).
  const [liveText, setLiveText] = useState<string | null>(null);

  useEffect(() => {
    if (!isEditing || !editableRef.current) return;
    const el = editableRef.current;
    // React Flow renders a freshly-added node with `visibility: hidden` until its
    // ResizeObserver measures it a frame or two later — focusing before then is a
    // silent no-op, so retry across frames until the focus actually lands. Budget is
    // generous (not just 2-3 frames) since real-time collaboration adds background
    // work (WebSocket messages, Storage sync) competing for the same event loop.
    let frame: number;
    let attempts = 0;
    const tryFocus = () => {
      el.focus();
      if (document.activeElement !== el) {
        if (attempts++ < 60) frame = requestAnimationFrame(tryFocus);
        return;
      }
      placeCaretAtClickPoint(el);
    };
    tryFocus();
    return () => cancelAnimationFrame(frame);
  }, [isEditing, id]);

  // Polygon shapes have a fixed box (see SHAPE_DEFAULT_WIDTH), so their label is
  // shrunk until it fits the shape's safe zone instead of spilling past the outline
  // and being clipped — a long label, or Burmese with its taller lines, used to.
  // Computed up here because hooks can't sit after the early returns below.
  const polygonRef = useRef<HTMLDivElement>(null);
  const polygonRowRef = useRef<HTMLDivElement>(null);
  const isPolygonCard = POLYGON_SHAPES.has(shape) && !imageOnly && !fileOnly && !textOnly && !sticky;
  const polygonBoxWidth = explicitWidth != null && explicitHeight != null ? explicitWidth : SHAPE_DEFAULT_WIDTH[size];
  const polygonBoxHeight =
    explicitWidth != null && explicitHeight != null ? explicitHeight : polygonBoxWidth * (SHAPE_ASPECT[shape] ?? 1);
  const fittedPolygonFontSize = useFitFontSize(
    polygonRef,
    polygonRowRef,
    dynamicFontSize(polygonBoxHeight),
    isPolygonCard && explicitFontSize == null,
    `${label}|${shape}|${polygonBoxWidth}x${polygonBoxHeight}|${icon ?? ""}|${bold ?? ""}`,
  );

  // A corner drag (2b-8): ideas and text boxes scale their text with the box, a
  // sticky keeps its text size, a shape that fits its own text keeps fitting it.
  const resizeMode = resizeTextMode({ sticky, textOnly, imageOnly, fileOnly, shape, fontSize: explicitFontSize });
  // (A shape that fits its text has no size to start from; one with its own size
  // starts from that, so the fitted size never matters here.)
  const drawnFont = effectiveFontSize(sizeInput, {
    text: sticky && isEditing && liveText !== null ? liveText : undefined,
  });
  const resizeText = useResizeText(id, resizeMode, drawnFont);
  const resizeHandlers = {
    onResizeStart: resizeText.onResizeStart,
    onResize: resizeText.onResize,
    onResizeEnd: resizeText.onResizeEnd,
  };

  function commitEdit(rawText: string) {
    const text = rawText.trim();
    setEditingNode(null);
    // A text box with nothing in it is invisible on the canvas — instead of leaving an
    // empty node lying around, remove it (through the normal delete path, so Undo
    // brings it back). Cards and stickies keep their visible "Empty idea/note" frame.
    if (textOnly && text === "" && !useEditorStore.getState().edges.some((e) => e.source === id)) {
      deleteNodeWithUndo(id, "Empty text box removed");
      return;
    }
    updateNodeLabel(id, text);
  }

  // 3z: pasted Zawgyi converted (or its Undo) after the label was closed.
  const replaceInLabel = (from: string, to: string) => replaceInSavedLabel(id, from, to);

  // ⌘B / Ctrl+B while typing a label: bold for the whole idea (labels are plain text).
  function toggleBold() {
    const state = useEditorStore.getState();
    const node = state.nodes.find((n) => n.id === id);
    if (node) state.updateNodeStyle(id, boldPatch(node.data));
  }

  // Shared by both render paths: the four invisible border strips that let a
  // connection start from anywhere on the perimeter, plus the whole-node drop target
  // shown only while another node's connection drag is in progress.
  const connectionHandles = (
    <>
      {HANDLE_STRIPS.map((strip) => (
        <Handle key={strip.id} type="source" id={strip.id} position={strip.position} style={strip.style} />
      ))}
      {isConnectionTarget && <ConnectionDropTarget />}
      {isDropTarget && <MoveHereRing />}
    </>
  );

  // The floating controls (see node-chrome.tsx for the layout rules). The "+" set is
  // mounted only for the selected node, or as a 60% preview on the one hovered node,
  // and never while editing, dragging or read-only. The chevron shows on any kind of
  // node with children — read-only viewers can still fold branches locally.
  const knot = childCount > 0 ? directionOfPosition(knotPosition ?? Position.Right) : null;
  // Kept mounted while a connection drags out of one of them — unmounting the "+" it
  // started from would cut the drag off.
  const showAdds =
    !readOnly && !isEditing && !dragging && (selected || hovered || connectionRole === "source");
  const renderChrome = (directions: readonly AddDirection[]) => (
    <>
      <InfoButton visible={selected} atBottom={knot === "up"} onOpen={() => setInspectorNode(id)} />
      {locked && !readOnly && (
        <LockBadge
          visible={selected}
          atBottom={knot === "up"}
          onUnlock={() => useEditorStore.getState().setLocked([id], false)}
        />
      )}
      {knot && (
        <CollapseToggle
          side={knot}
          collapsed={collapsed}
          hiddenCount={hiddenDescendantCount}
          onToggle={() => toggleCollapsed(id)}
        />
      )}
      {knot && branchTally && <BranchTaskTally side={knot} tally={branchTally} />}
      {showAdds && (
        <SideAddButtons
          directions={directions}
          knot={knot}
          dimmed={!selected}
          onAdd={(direction) => addDirectionalNode(id, direction)}
        />
      )}
    </>
  );

  // A standalone image node: just the uploaded image (or a placeholder until the
  // upload lands), no label/dot/card chrome. Still fully a node — draggable,
  // connectable via the shared strips, selectable, deletable, and freely resizable
  // by dragging its corner handles, which keep the image's aspect ratio. Until the
  // first manual resize it's content-sized at the S/M/L preset width; after, it
  // fills the explicit width/height React Flow sets on the node.
  if (imageOnly) {
    const hasExplicitSize = explicitWidth != null && explicitHeight != null;
    return (
      <div
        {...hoverProps}
        className={cn("group relative", hasExplicitSize && "size-full")}
        title={remoteSelectorTitle}
        style={{
          boxShadow: remoteSelectors[0]
            ? `0 0 0 2px var(--card), 0 0 0 4px ${remoteSelectors[0].color}`
            : selected
              ? `0 0 0 2px ${color ?? "var(--primary)"}`
              : undefined,
          borderRadius: 12,
        }}
      >
        {connectionHandles}
        {imageUrl ? (
          // Private, per-node upload from local storage — never optimizable via
          // next/image's remote loader, hence a plain <img>.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={imageUrl}
            alt={label || "Image"}
            // max-w-none overrides Tailwind Preflight's `img { max-width: 100% }`,
            // which would otherwise cap the image to its parent's width — and the
            // parent is shrink-to-fit around this very image, so with the corner
            // handles' absolutely-positioned controls also present that resolves
            // to 0 and the node never measures itself out of React Flow's initial
            // hidden state.
            className={cn(
              "block max-w-none rounded-xl object-contain",
              hasExplicitSize ? "size-full" : "max-h-[420px]",
            )}
            style={hasExplicitSize ? undefined : { width: SIZE_IMAGE_WIDTH[size] }}
            draggable={false}
          />
        ) : (
          <div
            className={cn(
              "text-muted-foreground flex items-center justify-center rounded-xl border border-dashed",
              hasExplicitSize ? "size-full" : "h-32",
            )}
            style={hasExplicitSize ? undefined : { width: SIZE_IMAGE_WIDTH[size] }}
          >
            <ImageIcon className="size-6 animate-pulse" />
          </div>
        )}
        {renderChrome(ALL_DIRECTIONS)}
        {/* Rendered LAST so its corner handles sit above the connection strips in
            DOM order — the strips have pointer-events:all and would otherwise
            intercept a corner drag (starting a new connection instead of resizing).
            Handles are enlarged and given a high z-index for the same reason: the
            default 5px handle is too easily covered by the 10px-thick strips. */}
        {selected && !readOnly && !locked && (
          <CornerResizeHandles
            color={color ?? "var(--primary)"}
            keepAspectRatio
            minWidth={60}
            minHeight={40}
            // One undo entry per whole resize gesture, not one per pointer-move
            // frame — same treatment as a node drag (commitBeforeDrag on start).
            onResizeStart={commitBeforeDrag}
          />
        )}
      </div>
    );
  }

  // A generic file node: a compact chip (icon + filename + size), the non-image
  // counterpart of imageOnly — both created through the same "Add file" upload
  // button (see addFileNode), split only by whether the upload was an image. The
  // file itself lives in the usual attachments list; opening/downloading it is
  // done from there (Open details), same as any other attachment.
  if (fileOnly) {
    const bytes = fileSize ?? 0;
    const sizeLabel =
      bytes < 1024
        ? `${bytes} B`
        : bytes < 1024 * 1024
          ? `${(bytes / 1024).toFixed(1)} KB`
          : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return (
      <div
        {...hoverProps}
        className="group relative flex items-center gap-2 rounded-lg border-2 bg-card px-3 py-2 shadow-elev-1 transition-shadow hover:shadow-elev-2"
        title={remoteSelectorTitle}
        style={{
          borderColor: selected ? (color ?? "var(--primary)") : "var(--border)",
          boxShadow: remoteSelectors[0]
            ? `0 0 0 2px var(--card), 0 0 0 4px ${remoteSelectors[0].color}`
            : undefined,
        }}
      >
        {connectionHandles}
        <FileIcon className="text-muted-foreground size-5 shrink-0" />
        <div className="min-w-0">
          <div className="max-w-[180px] truncate text-sm font-medium">{label || "Untitled file"}</div>
          {fileSize != null && <div className="text-muted-foreground text-xs">{sizeLabel}</div>}
        </div>
        {renderChrome(ALL_DIRECTIONS)}
      </div>
    );
  }

  // A standalone free-floating text node: just the label itself, no card
  // background/border/shadow or color dot — mirrors the imageOnly branch above
  // (same "hide all chrome, keep everything else" shape). Editing works exactly
  // like the label in the main render path below (click/double-click to edit,
  // Enter/Escape to commit).
  if (textOnly) {
    const hasExplicitSize = explicitWidth != null && explicitHeight != null;
    // Once manually resized, the text tracks the box's actual height instead of
    // staying frozen at the small/medium/large preset (same treatment as the
    // main card render path below) — unless the user has set an explicit size.
    const fontSize = resizeText.liveFont ?? labelFontSize(sizeInput);
    const textAlignClass = LABEL_ALIGN_CLASS[labelAlign({ align, textOnly: true, label })];
    return (
      <div
        {...hoverProps}
        className={cn(
          "group relative",
          hasExplicitSize && "size-full",
          selected && SELECTION_OUTLINE,
          // Outside a collaborator's ring (which takes the 2–4px band) when both show.
          selected && remoteSelectors[0] && "outline-offset-[6px]",
        )}
        title={remoteSelectorTitle}
        data-label-px={fontSize ?? effectiveFontSize(sizeInput)}
        style={{
          color: inkColor(textColorOverride),
          boxShadow: remoteSelectors[0]
            ? `0 0 0 2px var(--card), 0 0 0 4px ${remoteSelectors[0].color}`
            : undefined,
          borderRadius: 8,
          fontSize,
        }}
      >
        {connectionHandles}
        {isEditing ? (
          <EditableLabel
            ref={editableRef}
            initialText={label}
            className={cn(
              "leading-snug whitespace-pre-wrap outline-none",
              !fontSize && SIZE_TEXT[size],
              hasExplicitSize ? "size-full" : cn("min-w-[4ch]", SIZE_WIDTH[size]),
              textAlignClass,
              weightClass,
            )}
            onCommit={commitEdit}
            onToggleBold={toggleBold}
            onReplaceSaved={replaceInLabel}
          />
        ) : (
          <span
            lang={myanmar.lang}
            className={cn(
              "block leading-snug break-words whitespace-pre-wrap",
              !fontSize && SIZE_TEXT[size],
              hasExplicitSize ? "size-full" : SIZE_WIDTH[size],
              textAlignClass,
              weightClass,
              !label && "text-muted-foreground italic",
              myanmar.className,
            )}
          >
            {label || "Empty text"}
          </span>
        )}
        {task && <TaskCheck nodeId={id} task={task} readOnly={readOnly} className="absolute top-full left-0 mt-1" />}
        {renderChrome(ALL_DIRECTIONS)}
        {selected && !readOnly && !locked && (
          <CornerResizeHandles
            color={color ?? "var(--primary)"}
            keepAspectRatio
            minWidth={40}
            minHeight={24}
            {...resizeHandlers}
          />
        )}
      </div>
    );
  }

  // A solid-color sticky note: the node's own color IS the whole visible fill,
  // full-bleed, with no card border/shadow — unlike every other node kind, where
  // color is just a small accent (dot, border, edge stroke). Text color is
  // computed for contrast against whichever palette color this note has.
  if (sticky) {
    const hasExplicitSize = explicitWidth != null && explicitHeight != null;
    // Old notes without a colour keep the amber they've always shown.
    const bg = storedColor ?? "#f59e0b";
    const textColor = readableTextColor(bg);
    const text = isEditing && liveText !== null ? liveText : label;
    // A sized note (every new one is 180×180) fits its text to the paper; an old
    // content-sized note keeps its S/M/L preset. An explicit text size wins.
    const fontSize = resizeText.liveFont ?? labelFontSize(sizeInput, { text });
    const stickyAlign = labelAlign({ align, sticky: true, label }, text);
    const ring = remoteSelectors[0]
      ? `0 0 0 2px var(--card), 0 0 0 4px ${remoteSelectors[0].color}`
      : selected
        ? `0 0 0 2px var(--card), 0 0 0 4px ${color ?? bg}`
        : isBlack(bg)
          ? "0 0 0 1px var(--border)" // black paper keeps an edge on the dark canvas
          : null;
    // Pressing the note's empty paper while typing would blur the editor (ending
    // the edit); keep editing and move the caret to the end instead. Capture
    // phase: React Flow's drag handler on the node wrapper stops the mousedown
    // from bubbling, so a bubble-phase onMouseDown here would never run.
    const keepEditingOnPaper = (e: React.MouseEvent<HTMLDivElement>) => {
      const el = editableRef.current;
      const target = e.target as HTMLElement;
      if (!isEditing || !el || el.contains(target)) return;
      if (target.closest("[data-node-chrome], .react-flow__handle, .react-flow__resize-control")) return;
      e.preventDefault();
      el.focus();
      placeCaretAtEnd(el);
    };
    const labelClass = cn(
      "block w-full leading-snug break-words whitespace-pre-wrap",
      LABEL_ALIGN_CLASS[stickyAlign],
      weightClass,
      !fontSize && SIZE_TEXT[size],
      !hasExplicitSize && SIZE_WIDTH[size],
    );
    return (
      <div
        {...hoverProps}
        className={cn(
          // A grid centres the text block vertically without making the editable
          // itself a flex box (flex inside contentEditable misplaces the caret).
          "group relative grid place-items-center rounded-lg p-4 font-semibold",
          hasExplicitSize && "size-full",
          // Room for the task row along the bottom (2b-12), even on a small old note.
          task && "pb-8",
        )}
        title={remoteSelectorTitle}
        data-label-px={fontSize ?? effectiveFontSize(sizeInput, { text })}
        style={{
          backgroundColor: bg,
          color: textColor,
          // Selection/collaborator rings first, then the paper's own lift.
          boxShadow: ring ? `${ring}, var(--elev-note)` : "var(--elev-note)",
          fontSize,
        }}
        onMouseDownCapture={keepEditingOnPaper}
      >
        {/* Lifted corners: two soft shadows tucked under the bottom corners, tilted
            outwards. They sit behind the note's paper (negative z inside React
            Flow's node wrapper, which is its own stacking context), so only the
            shadow peeking out below each corner shows. */}
        <span
          aria-hidden
          className="pointer-events-none absolute bottom-2.5 left-2 -z-10 h-1/4 w-2/5 -rotate-[4deg] rounded-lg shadow-[0_10px_12px_-2px_oklch(0_0_0/0.22)] dark:shadow-[0_10px_12px_-2px_oklch(0_0_0/0.6)]"
        />
        <span
          aria-hidden
          className="pointer-events-none absolute right-2 bottom-2.5 -z-10 h-1/4 w-2/5 rotate-[4deg] rounded-lg shadow-[0_10px_12px_-2px_oklch(0_0_0/0.22)] dark:shadow-[0_10px_12px_-2px_oklch(0_0_0/0.6)]"
        />
        {connectionHandles}
        {isEditing ? (
          <EditableLabel
            ref={editableRef}
            initialText={label}
            className={cn(labelClass, "min-w-[6ch] outline-none")}
            onTextChange={setLiveText}
            onCommit={(t) => {
              setLiveText(null);
              commitEdit(t);
            }}
            onToggleBold={toggleBold}
            onReplaceSaved={replaceInLabel}
          />
        ) : (
          <span
            lang={myanmar.lang}
            className={cn(labelClass, !label && "italic opacity-60", myanmar.className)}
          >
            {label || "Empty note"}
          </span>
        )}
        {task && <TaskCheck nodeId={id} task={task} readOnly={readOnly} onPaper className="absolute bottom-2 left-3" />}
        {renderChrome(ALL_DIRECTIONS)}
        {selected && !readOnly && !locked && (
          <CornerResizeHandles
            color={textColor}
            minWidth={100}
            minHeight={80}
            {...resizeHandlers}
          />
        )}
      </div>
    );
  }

  const isPolygon = POLYGON_SHAPES.has(shape);
  const cardAlignClass = LABEL_ALIGN_CLASS[labelAlign({ align, shape, label })];
  // Same explicit-dimensions convention as the image node above: undefined until the
  // card is manually resized (the corner handles below), content-sized via the
  // S/M/L preset up to that point. Once resized, the preset's own min/max-width
  // bounds no longer apply — the whole point of dragging a handle is to go past
  // them either way.
  const hasExplicitSize = explicitWidth != null && explicitHeight != null;

  // A polygon can't shrink-wrap its label like a plain rectangle does (there's no
  // way to keep content clear of a diagonal edge without knowing the box's actual
  // pixel size), so it gets a fixed default box instead of content-driven sizing —
  // still scaled by the size preset, and still freely resizable past that default
  // via the handles below. safeZonePx below is then an exact, per-shape computed
  // inset (see SHAPE_SAFE_ZONE) that keeps the label inside the visible outline
  // rather than overflowing past it.
  const polygonWidth = hasExplicitSize ? explicitWidth : SHAPE_DEFAULT_WIDTH[size];
  const polygonHeight = hasExplicitSize
    ? explicitHeight
    : polygonWidth * (SHAPE_ASPECT[shape] ?? 1);
  const safeZone = SHAPE_SAFE_ZONE[shape];
  const safeZonePx = safeZone && {
    paddingTop: polygonHeight * safeZone.top,
    paddingRight: polygonWidth * safeZone.right,
    paddingBottom: polygonHeight * safeZone.bottom,
    paddingLeft: polygonWidth * safeZone.left,
  };
  // A polygon's text always tracks its (fixed-default or resized) real height —
  // there's no shrink-to-fit case to preserve a preset look for, unlike the plain
  // rectangle/pill card, which only switches to dynamic sizing once manually
  // resized (hasExplicitSize) and otherwise keeps its original preset look. Either
  // way, an explicit user-set size takes priority over both.
  const computedFontSize =
    resizeText.liveFont ?? labelFontSize(sizeInput, { fitted: isPolygon ? fittedPolygonFontSize : undefined });

  return (
    <div
      {...hoverProps}
      ref={isPolygon ? polygonRef : undefined}
      className={cn(
        "group relative text-card-foreground transition-shadow",
        // `isolate` (not overflow-hidden) keeps the shape SVG's -z-10 inside this card
        // without clipping the chrome that floats outside it; the label row clips.
        isPolygon ? "isolate" : hasExplicitSize ? "size-full" : SIZE_WIDTH[size],
        isPolygon ? undefined : SIZE_TEXT[size],
        isPolygon
          ? "bg-transparent"
          : cn(
              "border-2 bg-card",
              SIZE_PAD[size],
              shape === "rectangle" ? "rounded-none" : shape === "pill" ? "rounded-full" : "rounded-xl",
            ),
        // A polygon's shadow is drawn by its own SVG below instead (a box-shadow
        // here would fall across the invisible rectangular bounding box, not the
        // shape's actual silhouette).
        !isPolygon && (selected ? "shadow-elev-2" : "shadow-elev-1 hover:shadow-elev-2"),
      )}
      title={remoteSelectorTitle}
      data-label-px={computedFontSize ?? effectiveFontSize(sizeInput)}
      style={{
        // A polygon's outline is drawn by its own SVG below instead — this div stays
        // borderless so no rectangular edge shows through its points.
        borderColor: isPolygon ? undefined : selected ? (color ?? "var(--primary)") : "var(--border)",
        // Ring sits outside the node's own border (a card-colored gap, then the
        // collaborator's color) so local selection and remote selection never visually
        // collide, even when both are true at once.
        boxShadow: remoteSelectors[0]
          ? `0 0 0 2px var(--card), 0 0 0 4px ${remoteSelectors[0].color}`
          : undefined,
        fontSize: computedFontSize,
        // Always the shape's real pixel size (fixed default, or whatever it's been
        // resized to) — border-box, so safeZonePx's padding below sits inside this,
        // not added on top of it.
        ...(isPolygon ? { width: polygonWidth, height: polygonHeight, ...safeZonePx } : undefined),
      }}
    >
      {isPolygon && (
        // A rectangular border can't follow a diagonal-edged shape, so the
        // shape/fill/stroke are drawn here instead, sized to the card's own
        // bounding box — the actual content (and the connection handles below,
        // which anchor to that same box) stays in normal, unrotated layout on top.
        // The outline is always visible (a neutral border color at rest, the
        // node's own accent color once selected) — otherwise a white fill on a
        // near-white canvas makes the whole shape disappear the moment it's
        // deselected, leaving only the invisible bounding box's card-like
        // presence (fixed by the drop-shadow filter below, which follows this
        // exact silhouette instead of that rectangle).
        <svg
          data-shape-outline=""
          className="pointer-events-none absolute inset-0 -z-10 size-full"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          style={{ filter: "var(--elev-filter)" }}
        >
          {shape === "ellipse" ? (
            <ellipse
              cx={50}
              cy={50}
              rx={48.5}
              ry={48.5}
              className="fill-card"
              stroke={selected ? (color ?? "var(--primary)") : "var(--border)"}
              strokeWidth={selected ? 3 : 2}
              vectorEffect="non-scaling-stroke"
            />
          ) : (
            <polygon
              points={SHAPE_POINTS[shape]}
              className="fill-card"
              stroke={selected ? (color ?? "var(--primary)") : "var(--border)"}
              strokeWidth={selected ? 3 : 2}
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
      )}

      {/* Border-perimeter connection strips + whole-node drop target (see the
          connectionHandles definition above — shared with the image-only path). */}
      {connectionHandles}

      {imageUrl &&
        (shape === "rounded" || shape === "rectangle" ? (
          // Bleeds to the card's own edges (negative margin cancels the card's own
          // padding) and nests inside its rounding — 10px vs. the card's 12px
          // (rounded-xl) accounts for the 2px border between the two. Private,
          // per-node upload from local storage — never optimizable via next/image's
          // remote loader, hence plain <img>.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={imageUrl}
            alt=""
            className={cn(
              "-mx-4 -mt-2.5 mb-2 h-24 w-[calc(100%+2rem)] object-cover",
              shape === "rectangle" ? "rounded-none" : "rounded-t-[10px]",
            )}
          />
        ) : (
          // Pill/polygon outlines don't have a flat top edge to bleed a rectangular
          // image into — an inset thumbnail avoids the two shapes visibly clashing.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageUrl} alt="" className="mb-2 h-16 w-full rounded-md object-cover" />
        ))}

      <div
        ref={isPolygon ? polygonRowRef : undefined}
        className={cn("flex items-center gap-2", isPolygon && "size-full justify-center overflow-hidden")}
      >
        {icon ? (
          // An emoji/icon replaces the color dot when set — a bigger, at-a-glance
          // marker. leading-none keeps it vertically centered with the label text.
          <span className="shrink-0 text-base leading-none select-none" aria-hidden="true">
            {icon}
          </span>
        ) : (
          <span
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: color ?? "var(--muted-foreground)" }}
          />
        )}
        {isEditing ? (
          <EditableLabel
            ref={editableRef}
            initialText={label}
            polygon={isPolygon}
            className={cn(
              "min-w-[2ch] flex-1 leading-snug whitespace-pre-wrap outline-none",
              cardAlignClass,
              weightClass,
            )}
            onCommit={commitEdit}
            onToggleBold={toggleBold}
            onReplaceSaved={replaceInLabel}
          />
        ) : (
          <span
            lang={myanmar.lang}
            className={cn(
              "flex-1 leading-snug break-words whitespace-pre-wrap",
              cardAlignClass,
              weightClass,
              !label && "text-muted-foreground italic",
              myanmarTextProps(label, { polygon: isPolygon }).className,
            )}
          >
            {label || "Empty idea"}
          </span>
        )}
      </div>

      {(note || task) && (
        <div className="mt-1.5 flex items-center gap-2 pl-4 text-muted-foreground">
          {note && <StickyNote className="size-3" aria-label="Has a note" />}
          {task && <TaskCheck nodeId={id} task={task} readOnly={readOnly} />}
        </div>
      )}

      {renderChrome(ALL_DIRECTIONS)}

      {/* Same treatment as the image node's resizer above: rendered LAST so its
          corner handles sit above the connection strips (which would otherwise
          intercept a corner drag as a new connection instead of a resize). Like
          Freeform's corner, the card keeps its proportions and its text scales
          with it (2b-8); "Fit to text" lets it wrap its text again. */}
      {selected && !readOnly && !locked && (
        <CornerResizeHandles
          color={color ?? "var(--primary)"}
          keepAspectRatio
          minWidth={100}
          minHeight={44}
          {...resizeHandlers}
        />
      )}
    </div>
  );
}

// A frame (3-3) has its own small component (frame-node.tsx); everything else is an idea.
function MindmapNodeOrFrame(props: NodeProps<MindmapNodeType>) {
  const frame = useEditorStore((s) => ownNode(s, props.id)?.data.frame === true);
  return frame ? <FrameNode {...props} /> : <MindmapNodeImpl {...props} />;
}

export const MindmapNode = memo(MindmapNodeOrFrame);
