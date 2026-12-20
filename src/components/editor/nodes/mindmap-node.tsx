"use client";

import { memo, useEffect, useRef, useState } from "react";
import { Handle, Position, NodeResizeControl, useConnection, type NodeProps } from "@xyflow/react";
import { StickyNote, CheckSquare, Square, ImageIcon, File as FileIcon } from "lucide-react";

import type { MindmapNode as MindmapNodeType, NodeSize } from "@/types/mindmap";
import { useEditorStore } from "@/store/editor-store";
import { getChildIds, getDescendantIds } from "@/lib/mindmap/tree-utils";
import { useRemoteSelectors } from "@/components/editor/collab/use-remote-selectors";
import { consumeEditClickPoint } from "@/lib/mindmap/canvas-cursor";
import { dynamicFontSize, readableTextColor, stickyFontSize, stickyTextCentered } from "@/lib/mindmap/node-style";
import { cn } from "@/lib/utils";
import { myanmarTextProps } from "@/lib/i18n/script";
import { useFitFontSize } from "@/components/editor/nodes/use-fit-font-size";
import { EditableLabel } from "@/components/editor/nodes/editable-label";
import { deleteNodeWithUndo } from "@/lib/mindmap/delete-with-undo";
import { getPrimaryFanSide } from "@/lib/mindmap/edge-docking";
import {
  ALL_DIRECTIONS,
  CollapseToggle,
  InfoButton,
  SideAddButtons,
  directionOfPosition,
  useNodeHover,
  type AddDirection,
} from "@/components/editor/nodes/node-chrome";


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

// A node resizes only from its 4 corners — no separate top/bottom/left/right edge
// handles (NodeResizer renders all 8 by default) — so a drag always scales both
// dimensions from one point, never stretches just width or just height in
// isolation. Handles stay invisible (opacity 0, not unmounted) the same way the
// old NodeResizer-based ones did: dragging still works from these exact hit areas,
// just without a square cluttering a node that isn't being resized right now — the
// node's own border already shows selection.
function CornerResizeHandles({
  color,
  minWidth,
  minHeight,
  keepAspectRatio,
  onResizeStart,
}: {
  color: string;
  minWidth: number;
  minHeight: number;
  keepAspectRatio?: boolean;
  onResizeStart: () => void;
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
const SIZE_IMAGE_WIDTH: Record<NodeSize, number> = { small: 150, medium: 240, large: 360 };

// Point lists for every non-rectangular shape, in a shared 0-100 viewBox — the same
// technique already established for the diamond: an SVG polygon drawn behind the
// card's content, with preserveAspectRatio="none" so it stretches to whatever the
// node's actual (possibly manually resized) box is, rather than staying square.
const POLYGON_SHAPES = new Set(["diamond", "triangle", "pentagon", "parallelogram", "chevron"]);
const SHAPE_POINTS: Record<string, string> = {
  diamond: "50,3 97,50 50,97 3,50",
  triangle: "50,3 97,97 3,97",
  pentagon: "50,3 96,35 78,89 22,89 4,35",
  parallelogram: "20,10 100,10 80,90 0,90",
  chevron: "0,25 60,25 60,5 100,50 60,95 60,75 0,75",
};
// The largest axis-aligned rectangle that fits inside each polygon above, as
// fractions of the box's own width/height (with a little extra margin beyond the
// true geometric maximum for breathing room) — content is padded by exactly these
// fractions so a label stays inside the visible outline instead of overflowing
// past its slanted edges. Worked out per shape from SHAPE_POINTS:
// - diamond: vertices at the box's edge-midpoints, so the biggest inscribed
//   rectangle is exactly the centered 50%-width/50%-height box.
// - triangle: apex up, base at the bottom — the biggest rectangle sitting on the
//   base is 50% of the base width and the bottom 50% of the height.
// - pentagon: the lower (flat-bottomed) trapezoid section is the safe area — its
//   narrowest point (the base, 56% wide) bounds the whole section from the
//   shoulder line down.
// - parallelogram: a full-height band clear of both slanted sides.
// - chevron: the rectangular body to the left of the arrowhead.
const SHAPE_SAFE_ZONE: Record<string, { top: number; right: number; bottom: number; left: number }> = {
  diamond: { top: 0.28, right: 0.28, bottom: 0.28, left: 0.28 },
  triangle: { top: 0.54, right: 0.27, bottom: 0.08, left: 0.27 },
  pentagon: { top: 0.37, right: 0.24, bottom: 0.13, left: 0.24 },
  parallelogram: { top: 0.12, right: 0.22, bottom: 0.12, left: 0.22 },
  chevron: { top: 0.28, right: 0.44, bottom: 0.28, left: 0.06 },
};
// A polygon shape can't shrink-wrap its label the way a plain rectangle does — the
// safe-zone padding above only keeps content inside the outline if the box's own
// size is actually known, which shrink-to-fit sizing can't give us. So an
// un-resized polygon node gets a fixed default size instead (still scaled by the
// small/medium/large preset), and only grows from there once manually resized.
const SHAPE_DEFAULT_WIDTH: Record<NodeSize, number> = { small: 130, medium: 170, large: 230 };
// Height-to-width ratio of that default box, per shape — diamond/pentagon read
// naturally square-ish, triangle a touch shorter, parallelogram/chevron are
// intentionally wide rather than square.
const SHAPE_ASPECT: Record<string, number> = {
  diamond: 1,
  triangle: 0.86,
  pentagon: 0.95,
  parallelogram: 0.55,
  chevron: 0.5,
};

function MindmapNodeImpl({ id, dragging }: NodeProps<MindmapNodeType>) {
  // Selection is driven entirely by our own store (selectedNodeId), not React Flow's
  // internal node.selected flag — store actions like addChildNode change selection
  // programmatically without going through RF's click handling, so RF's own flag
  // would drift out of sync (see nodesSelectable={false} on the canvas).
  // Selection is a set now (multi-select via marquee / Cmd-click) — a node is
  // "selected" if it's anywhere in it. `.includes` returns a primitive boolean, so no
  // useShallow guard is needed.
  const selected = useEditorStore((s) => s.selectedNodeIds.includes(id));
  const label = useEditorStore((s) => s.nodes.find((n) => n.id === id)?.data.label ?? "");
  const myanmar = myanmarTextProps(label);
  const color = useEditorStore((s) => s.nodes.find((n) => n.id === id)?.data.color);
  const collapsed = useEditorStore((s) => s.nodes.find((n) => n.id === id)?.data.collapsed ?? false);
  const shape = useEditorStore((s) => s.nodes.find((n) => n.id === id)?.data.shape ?? "rounded");
  const size = useEditorStore((s) => s.nodes.find((n) => n.id === id)?.data.size ?? "medium");
  // Set only once the user adjusts it via NodeTextSizePicker — takes priority over
  // both the size preset and dynamicFontSize's box-driven calc below, in every
  // render branch that shows the label as real (scalable) text.
  const explicitFontSize = useEditorStore((s) => s.nodes.find((n) => n.id === id)?.data.fontSize);
  const icon = useEditorStore((s) => s.nodes.find((n) => n.id === id)?.data.icon);
  const imageOnly = useEditorStore((s) => s.nodes.find((n) => n.id === id)?.data.imageOnly ?? false);
  const fileOnly = useEditorStore((s) => s.nodes.find((n) => n.id === id)?.data.fileOnly ?? false);
  const textOnly = useEditorStore((s) => s.nodes.find((n) => n.id === id)?.data.textOnly ?? false);
  const sticky = useEditorStore((s) => s.nodes.find((n) => n.id === id)?.data.sticky ?? false);
  // Explicit dimensions once an image node has been manually resized (the corner
  // handles below write these top-level props via onNodesChange). Undefined until
  // first resize — the node is content-sized (image at its preset width) up to
  // that point.
  const explicitWidth = useEditorStore((s) => s.nodes.find((n) => n.id === id)?.width);
  const explicitHeight = useEditorStore((s) => s.nodes.find((n) => n.id === id)?.height);
  const note = useEditorStore((s) => s.nodes.find((n) => n.id === id)?.data.note);
  const task = useEditorStore((s) => s.nodes.find((n) => n.id === id)?.data.task);
  // First image attachment only — a small cover thumbnail, not a gallery, matching
  // the note/task indicators' "presence, not full content" treatment. The full list
  // (with the rest, if any) stays in the inspector panel.
  const imageUrl = useEditorStore(
    (s) => s.attachments.find((a) => a.nodeId === id && a.mimeType.startsWith("image/"))?.url,
  );
  // A fileOnly node's own (non-image) upload — just its size, to show alongside
  // the filename already carried in the node's label.
  const fileSize = useEditorStore((s) => s.attachments.find((a) => a.nodeId === id)?.size);
  const childCount = useEditorStore((s) => getChildIds(s.edges, id).length);
  const hiddenDescendantCount = useEditorStore((s) =>
    collapsed ? getDescendantIds(s.edges, id).length : 0,
  );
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
    `${label}|${shape}|${polygonBoxWidth}x${polygonBoxHeight}|${icon ?? ""}`,
  );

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

  // Shared by both render paths: the four invisible border strips that let a
  // connection start from anywhere on the perimeter, plus the whole-node drop target
  // shown only while another node's connection drag is in progress.
  const connectionHandles = (
    <>
      {HANDLE_STRIPS.map((strip) => (
        <Handle key={strip.id} type="source" id={strip.id} position={strip.position} style={strip.style} />
      ))}
      {isConnectionTarget && <ConnectionDropTarget />}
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
      {knot && (
        <CollapseToggle
          side={knot}
          collapsed={collapsed}
          hiddenCount={hiddenDescendantCount}
          onToggle={() => toggleCollapsed(id)}
        />
      )}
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
        {selected && !readOnly && (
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
    const fontSize = explicitFontSize ?? (hasExplicitSize ? dynamicFontSize(explicitHeight) : undefined);
    return (
      <div
        {...hoverProps}
        className={cn("group relative", hasExplicitSize && "size-full")}
        title={remoteSelectorTitle}
        style={{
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
            )}
            onCommit={commitEdit}
          />
        ) : (
          <span
            lang={myanmar.lang}
            className={cn(
              "block leading-snug break-words whitespace-pre-wrap",
              !fontSize && SIZE_TEXT[size],
              hasExplicitSize ? "size-full" : SIZE_WIDTH[size],
              !label && "text-muted-foreground italic",
              myanmar.className,
            )}
          >
            {label || "Empty text"}
          </span>
        )}
        {renderChrome(ALL_DIRECTIONS)}
        {selected && !readOnly && (
          <CornerResizeHandles
            color={color ?? "var(--primary)"}
            minWidth={40}
            minHeight={24}
            onResizeStart={commitBeforeDrag}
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
    const bg = color ?? "#f59e0b";
    const textColor = readableTextColor(bg);
    const text = isEditing && liveText !== null ? liveText : label;
    // A sized note (every new one is 180×180) fits its text to the paper; an old
    // content-sized note keeps its S/M/L preset. An explicit text size wins.
    const fontSize =
      explicitFontSize ??
      (hasExplicitSize ? stickyFontSize(explicitWidth, explicitHeight, text) : undefined);
    const centered = stickyTextCentered(text);
    const ring = remoteSelectors[0]
      ? `0 0 0 2px var(--card), 0 0 0 4px ${remoteSelectors[0].color}`
      : selected
        ? `0 0 0 2px var(--card), 0 0 0 4px ${bg}`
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
      centered ? "text-center" : "text-left",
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
        )}
        title={remoteSelectorTitle}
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
          />
        ) : (
          <span
            lang={myanmar.lang}
            className={cn(labelClass, !label && "italic opacity-60", myanmar.className)}
          >
            {label || "Empty note"}
          </span>
        )}
        {renderChrome(ALL_DIRECTIONS)}
        {selected && !readOnly && (
          <CornerResizeHandles
            color={textColor}
            minWidth={100}
            minHeight={80}
            onResizeStart={commitBeforeDrag}
          />
        )}
      </div>
    );
  }

  const isPolygon = POLYGON_SHAPES.has(shape);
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
    explicitFontSize ??
    (isPolygon ? fittedPolygonFontSize : hasExplicitSize ? dynamicFontSize(explicitHeight) : undefined);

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
          className="pointer-events-none absolute inset-0 -z-10 size-full"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          style={{ filter: "var(--elev-filter)" }}
        >
          <polygon
            points={SHAPE_POINTS[shape]}
            className="fill-card"
            stroke={selected ? (color ?? "var(--primary)") : "var(--border)"}
            strokeWidth={selected ? 3 : 2}
            vectorEffect="non-scaling-stroke"
          />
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
              isPolygon && "text-center",
            )}
            onCommit={commitEdit}
          />
        ) : (
          <span
            lang={myanmar.lang}
            className={cn(
              "flex-1 leading-snug break-words whitespace-pre-wrap",
              isPolygon && "text-center",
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
          {task &&
            (task.done ? (
              <CheckSquare className="size-3 text-primary" aria-label="Task done" />
            ) : (
              <Square className="size-3" aria-label="Task not done" />
            ))}
        </div>
      )}

      {renderChrome(ALL_DIRECTIONS)}

      {/* Same treatment as the image node's resizer above: rendered LAST so its
          corner handles sit above the connection strips (which would otherwise
          intercept a corner drag as a new connection instead of a resize). No
          keepAspectRatio — unlike an image, a text card's width and height are
          independent. */}
      {selected && !readOnly && (
        <CornerResizeHandles
          color={color ?? "var(--primary)"}
          minWidth={100}
          minHeight={44}
          onResizeStart={commitBeforeDrag}
        />
      )}
    </div>
  );
}

export const MindmapNode = memo(MindmapNodeImpl);
