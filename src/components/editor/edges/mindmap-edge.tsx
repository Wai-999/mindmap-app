"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { BaseEdge, EdgeLabelRenderer, getBezierPath, Position, useInternalNode, type EdgeProps } from "@xyflow/react";
import { toast } from "sonner";

import type { MindmapEdge as MindmapEdgeType } from "@/types/mindmap";
import { useEditorStore } from "@/store/editor-store";
import { nodeById } from "@/lib/mindmap/graph-index";
import { dockAvoiding, getFloatingEdgeParams, type Rect } from "@/lib/mindmap/floating-edge";
import { edgeMode, getBranchSideMap, getTreeLayoutModes, resolveHierarchyEdgeParams } from "@/lib/mindmap/edge-docking";
import { getFocusedSubtree } from "@/lib/mindmap/focus";
import { edgeDim, FOCUS_DIM } from "@/lib/mindmap/dim";
import { activeFindQuery, findMatchSet, useFindStore } from "@/store/find-store";
import { branchStrokeColor } from "@/lib/mindmap/color";
import { clipEdgeLabel, edgeColor, resolveEdgeLook } from "@/lib/mindmap/edge-style";
import { EDGE_LABEL_MAX } from "@/lib/validations/mindmap";
import { isComposingKey } from "@/components/editor/keyboard/shortcut-scope";
import { cn } from "@/lib/utils";
import { LinkBar } from "./link-bar";

// Right-clicking a link (mindmap-canvas) opens its "Make branch" menu.
export const OPEN_LINK_MENU_EVENT = "mindmap:open-link-menu";
// Double-click, Enter or F2 on a selected link edits its label (2b-1).
export const EDIT_LINK_LABEL_EVENT = "mindmap:edit-link-label";

export function MindmapEdge({
  id,
  source,
  target,
  data,
  sourceX,
  sourceY,
  sourcePosition,
  targetX,
  targetY,
  targetPosition,
}: EdgeProps<MindmapEdgeType>) {
  const isLink = data?.kind === "link";
  const readOnly = useEditorStore((s) => s.readOnly);
  const isSelected = useEditorStore((s) => s.selectedEdgeId === id);
  // Parent's colour, or the child's under a pastel note (see branchStrokeColor).
  const color = useEditorStore((s) =>
    branchStrokeColor(
      nodeById(s.nodes).get(source)?.data,
      nodeById(s.nodes).get(target)?.data,
    ),
  );
  // Fades with either end in focus mode or Find (lib/mindmap/dim.ts). The selector
  // returns a plain number, so this edge only re-renders when its fade actually
  // changes (both sets are cached, so it's cheap). Out of focus it's also out of
  // reach: no bar.
  const findQuery = useFindStore(activeFindQuery);
  const dimOpacity = useEditorStore((s) =>
    edgeDim(source, target, getFocusedSubtree(s.edges, s.focusedNodeId), findMatchSet(s.nodes, findQuery)),
  );
  const dimmed = dimOpacity === FOCUS_DIM;
  // Every edge floats between (at most) 4 fixed docking points per node — each end
  // sits at the midpoint of whichever side of its node faces the other node, so the
  // connection rotates between those points as either end moves, instead of staying
  // pinned to whichever side handle the drag happened to touch (or, for a hierarchy
  // edge, to a fixed right/left pair that only looks right when the child happens to
  // sit to the parent's right). Tree/radial layout only ever computes node
  // *positions*, never anchor sides, so applying this to hierarchy edges too doesn't
  // affect layout — only how the line reaches wherever the node actually ended up,
  // including after being dragged anywhere by hand. Sibling edges leaving the same
  // source toward the same side automatically share one exit point this way, with no
  // extra bookkeeping needed (see floating-edge.ts).
  // Hierarchy edges dock by their tree's layout (one knot per side — see
  // edge-docking.ts) — by the child's mode, so a line to a vertical branch (3-4) leaves
  // its main idea from the top or bottom; free-form link edges keep the dominant-side
  // rule above. A primitive selector, so an edge re-renders only if its mode flips.
  const treeMode = useEditorStore((s) =>
    isLink ? null : edgeMode(getTreeLayoutModes(s.nodes, s.edges), source, target),
  );
  const selectEdge = useEditorStore((s) => s.selectEdge);
  const updateLinkEdge = useEditorStore((s) => s.updateLinkEdge);
  // The Make-branch menu: opened from the bar's Branch button, or by a right-click
  // (then it lists the bar's other actions too).
  const [menuOpen, setMenuOpen] = useState<false | "bar" | "rightClick">(false);

  // Editing the label happens right on the line, in a small text box.
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const editingRef = useRef(false);
  const warnedRef = useRef(false);
  const startEditing = useCallback(() => {
    if (!isLink || useEditorStore.getState().readOnly) return;
    setDraft(useEditorStore.getState().edges.find((e) => e.id === id)?.data?.label ?? "");
    warnedRef.current = false;
    editingRef.current = true;
    setEditing(true);
  }, [id, isLink]);
  const finishEditing = (save: boolean) => {
    // Enter then the box's blur would finish twice.
    if (!editingRef.current) return;
    editingRef.current = false;
    setEditing(false);
    if (save) updateLinkEdge(id, { label: draft });
  };

  useEffect(() => {
    if (!isLink) return;
    const open = (e: Event) => {
      if ((e as CustomEvent<string>).detail === id) setMenuOpen("rightClick");
    };
    const edit = (e: Event) => {
      if ((e as CustomEvent<string>).detail === id) startEditing();
    };
    window.addEventListener(OPEN_LINK_MENU_EVENT, open);
    window.addEventListener(EDIT_LINK_LABEL_EVENT, edit);
    return () => {
      window.removeEventListener(OPEN_LINK_MENU_EVENT, open);
      window.removeEventListener(EDIT_LINK_LABEL_EVENT, edit);
    };
  }, [id, isLink, startEditing]);
  // One arrowhead definition per edge, drawn in the edge's own colour and turned to
  // fit either end (auto-start-reverse). useId keeps ids unique on the page.
  const markerId = `mm-arrow-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  // The sides of each end's idea that branch lines use, only needed for a link with
  // an arrowhead — see dockAvoiding. A string, so it re-renders only on change.
  const branchSides = useEditorStore((s) => {
    if (!isLink || (data?.startMarker !== "arrow" && data?.endMarker !== "arrow")) return "|";
    const map = getBranchSideMap(s.nodes, s.edges);
    const list = (nodeId: string) => [...(map.get(nodeId) ?? [])].sort().join(",");
    return `${list(source)}|${list(target)}`;
  });
  const sourceNode = useInternalNode(source);
  const targetNode = useInternalNode(target);

  let pathParams = { sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition };
  if (sourceNode && targetNode) {
    const sourceRect: Rect = {
      x: sourceNode.internals.positionAbsolute.x,
      y: sourceNode.internals.positionAbsolute.y,
      width: sourceNode.measured.width ?? 0,
      height: sourceNode.measured.height ?? 0,
    };
    const targetRect: Rect = {
      x: targetNode.internals.positionAbsolute.x,
      y: targetNode.internals.positionAbsolute.y,
      width: targetNode.measured.width ?? 0,
      height: targetNode.measured.height ?? 0,
    };
    const params = treeMode
      ? resolveHierarchyEdgeParams(sourceRect, targetRect, treeMode)
      : getFloatingEdgeParams(sourceRect, targetRect);
    let s = { x: params.sx, y: params.sy, position: params.sourcePosition };
    let t = { x: params.tx, y: params.ty, position: params.targetPosition };
    const [sourceSides, targetSides] = branchSides.split("|").map((l) => (l ? (l.split(",") as Position[]) : []));
    if (data?.startMarker === "arrow") s = dockAvoiding(sourceRect, targetRect, sourceSides);
    if (data?.endMarker === "arrow") t = dockAvoiding(targetRect, sourceRect, targetSides);
    pathParams = {
      sourceX: s.x,
      sourceY: s.y,
      sourcePosition: s.position,
      targetX: t.x,
      targetY: t.y,
      targetPosition: t.position,
    };
  }

  const [edgePath, labelX, labelY] = getBezierPath(pathParams);
  const look = resolveEdgeLook(data, { branchColor: color, selected: isSelected });
  const label = isLink ? data?.label : undefined;
  const showBar = isLink && (isSelected || menuOpen !== false) && !readOnly && !dimmed;
  const showPill = isLink && (editing || !!label);
  const own = edgeColor(data?.colorOverride);

  const bar = showBar ? (
    <LinkBar
      edgeId={id}
      source={source}
      target={target}
      data={data}
      menuOpen={menuOpen !== false}
      menuFromRightClick={menuOpen === "rightClick"}
      onMenuOpenChange={(open) => setMenuOpen(open ? "bar" : false)}
      onEditLabel={startEditing}
    />
  ) : null;

  return (
    <>
      {(look.start || look.end) && (
        <defs>
          <marker
            id={markerId}
            viewBox="0 0 10 10"
            refX="8.5"
            refY="5"
            markerWidth="12"
            markerHeight="12"
            markerUnits="userSpaceOnUse"
            orient="auto-start-reverse"
          >
            <path d="M0,0 L10,5 L0,10 z" style={{ fill: look.stroke }} />
          </marker>
        </defs>
      )}
      {/* Selection shows as a soft band, so a coloured link keeps its own colour. */}
      {look.halo && (
        <path
          d={edgePath}
          fill="none"
          pointerEvents="none"
          data-export-hide
          style={{ stroke: "var(--primary)", strokeOpacity: 0.2, strokeWidth: 8, strokeLinecap: "round", opacity: dimOpacity }}
        />
      )}
      <BaseEdge
        id={id}
        path={edgePath}
        markerStart={look.start ? `url(#${markerId})` : undefined}
        markerEnd={look.end ? `url(#${markerId})` : undefined}
        style={{
          opacity: dimOpacity,
          stroke: look.stroke,
          strokeWidth: look.strokeWidth,
          strokeDasharray: look.dash,
          cursor: isLink ? "pointer" : undefined,
        }}
      />
      {/* The bar only surfaces once a link is clicked, instead of every link
          permanently showing its own controls — several crossing or nearby
          connections used to stack their buttons on top of each other; only one edge
          can ever be selected at a time, so this can't happen anymore. Hidden while
          dimmed in focus mode. With a label, the bar sits just above it. */}
      {(showPill || showBar) && (
        <EdgeLabelRenderer>
          {/* Its menus are portalled, but React still bubbles their clicks up here
              and on into the edge's own click (which would re-select this link and
              drop the selection a menu action just made) — so they stop here. */}
          <div
            className="nodrag nopan absolute"
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: "all",
              opacity: dimOpacity,
            }}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.stopPropagation()}
          >
            {showPill ? (
              <div className="relative">
                {editing ? (
                  <input
                    autoFocus
                    aria-label="Connection label"
                    placeholder="Label"
                    value={draft}
                    className="field-sizing-content block min-w-[8ch] max-w-[220px] rounded-md border border-primary bg-background px-2 py-0.5 text-center text-xs leading-relaxed text-foreground shadow-elev-1 outline-none"
                    onChange={(e) => {
                      const next = clipEdgeLabel(e.target.value);
                      if (next.length < e.target.value.length && !warnedRef.current) {
                        warnedRef.current = true;
                        toast(`A label can be up to ${EDGE_LABEL_MAX} characters.`);
                      }
                      setDraft(next);
                    }}
                    onKeyDown={(e) => {
                      // Enter that confirms a Burmese/CJK composition isn't "done".
                      if (isComposingKey(e.nativeEvent)) return;
                      if (e.key === "Enter") {
                        e.preventDefault();
                        finishEditing(true);
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        finishEditing(false);
                      }
                    }}
                    onBlur={() => finishEditing(true)}
                  />
                ) : (
                  <div
                    className={cn(
                      "max-w-[220px] cursor-pointer whitespace-pre-wrap break-words rounded-md border bg-background px-2 py-0.5 text-center text-xs leading-relaxed text-foreground shadow-elev-1",
                      isSelected && "border-primary",
                    )}
                    style={own && !isSelected ? { borderColor: own } : undefined}
                    data-link-label
                    onClick={() => selectEdge(id)}
                    onDoubleClick={startEditing}
                    onContextMenu={(e) => {
                      if (readOnly) return;
                      e.preventDefault();
                      selectEdge(id);
                      setMenuOpen("rightClick");
                    }}
                  >
                    {label}
                  </div>
                )}
                {bar && (
                  <div className="absolute bottom-full left-1/2 mb-1.5 -translate-x-1/2" data-export-hide>
                    {bar}
                  </div>
                )}
              </div>
            ) : (
              bar && <div data-export-hide>{bar}</div>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
