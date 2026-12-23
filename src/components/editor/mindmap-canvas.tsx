"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { toast } from "sonner";
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ConnectionMode,
  useReactFlow,
  useStoreApi,
} from "@xyflow/react";
import type {
  OnNodeDrag,
  NodeMouseHandler,
  EdgeMouseHandler,
  Connection,
  IsValidConnection,
  OnConnectEnd,
  OnReconnect,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import { useEditorStore } from "@/store/editor-store";
import { MindmapNode } from "@/components/editor/nodes/mindmap-node";
import { EDIT_LINK_LABEL_EVENT, MindmapEdge, OPEN_LINK_MENU_EVENT } from "@/components/editor/edges/mindmap-edge";
import { CanvasContextMenu } from "@/components/editor/canvas-context-menu";
import { inkColor } from "@/lib/mindmap/color";
import { connectToWithToast } from "@/lib/mindmap/connect-selected";
import type { MindmapEdge as MindmapEdgeType } from "@/types/mindmap";
import { collapsedIds, getHiddenIdsUnder, isHierarchyEdge } from "@/lib/mindmap/tree-utils";
import { getFocusedSubtree } from "@/lib/mindmap/focus";
import { withSelectionAndDim } from "@/lib/mindmap/dim";
import { withAriaLabels } from "@/lib/mindmap/aria";
import { activeFindQuery, findMatchSet, useFindStore } from "@/store/find-store";
import { canDropOnCanvas } from "@/lib/mindmap/paste-text";
import { pasteForeign } from "@/components/editor/keyboard/use-clipboard";
import { blockerMessage, connectionBlocker, resolveConnectEnd } from "@/lib/mindmap/connections";
import { setLastCanvasPoint, clearLastCanvasPoint, setEditClickPoint } from "@/lib/mindmap/canvas-cursor";
import { SelectionMiniToolbar } from "@/components/editor/nodes/node-mini-toolbar";
import { revealCenter } from "@/lib/mindmap/reveal";
import { dragFollowers, findDropTarget } from "@/lib/mindmap/structure";
import { frameContents, isFrame } from "@/lib/mindmap/frames";
import { rootRegions, type RootRegion } from "@/lib/mindmap/branch-side";
import type { MindmapNode as MindmapNodeType } from "@/types/mindmap";
import { shortLabel } from "@/lib/mindmap/node-label";
import { CANVAS_MAX_ZOOM, CANVAS_MIN_ZOOM } from "@/lib/mindmap/viewport-memory";
import { useSpacePan, useViewportMemory, useZoomToListener } from "@/components/editor/use-canvas-view";
import { SNAP_GRID, useSnapToGrid } from "@/components/editor/use-snap-to-grid";
import { cn } from "@/lib/utils";
import { motionMs } from "@/lib/motion";

// What a drag in progress carries along (2a-8): the dragged idea's unselected
// descendants — and a dragged frame's contents with their branches (3-3) — and where
// everything started, so each animation frame sets them to start + delta.
type DragSession = {
  anchorId: string;
  anchorStart: { x: number; y: number };
  followerStart: Record<string, { x: number; y: number }>;
  // Ideas that can't be a drop target: off screen (collapsed, outside focus).
  hidden: Set<string>;
  // A drop onto another idea only for a single dragged idea.
  single: boolean;
  frame: number | null;
  lastDelta: { x: number; y: number };
  // Where each dragged child of a main idea started around it (3-4: settleBranches).
  regions: Record<string, RootRegion>;
};

export const CONNECTION_DRAG_THRESHOLD_PX = 6;

// The line that follows the pointer while connecting: dashed like the link it makes.
const CONNECTION_LINE_STYLE = { stroke: "var(--primary)", strokeWidth: 2, strokeDasharray: "6 4" };

const nodeTypes = { mindmapNode: MindmapNode };
const edgeTypes = { mindmapEdge: MindmapEdge };

// endpoint: the map's API base — files dropped on the canvas are uploaded there.
// Without it (or on a view-only map) nothing can be dropped.
// One function for the life of the app (2b-19): a new one each render made the
// overview map redraw every idea's dot on every change.
function miniMapNodeColor(n: MindmapNodeType): string {
  // A frame (3-3) is a faint region, so the ideas in it still show.
  if (n.data.frame) return "rgba(148, 163, 184, 0.18)";
  return inkColor(n.data.color) ?? "#94a3b8";
}

export function MindmapCanvas({ endpoint }: { endpoint?: string } = {}) {
  const nodes = useEditorStore((s) => s.nodes);
  const edges = useEditorStore((s) => s.edges);
  const selectedNodeIds = useEditorStore((s) => s.selectedNodeIds);
  const focusedNodeId = useEditorStore((s) => s.focusedNodeId);
  const findQuery = useFindStore(activeFindQuery);
  const readOnly = useEditorStore((s) => s.readOnly);
  const onNodesChange = useEditorStore((s) => s.onNodesChange);
  const onEdgesChange = useEditorStore((s) => s.onEdgesChange);
  const selectNode = useEditorStore((s) => s.selectNode);
  const selectEdge = useEditorStore((s) => s.selectEdge);
  // Connect mode (2b-2): the next idea clicked gets linked, empty canvas gets a new idea.
  const connecting = useEditorStore((s) => !!s.connectFromId && s.nodes.some((n) => n.id === s.connectFromId));
  // Getting around (2b-9): the map opens where it was left; ⇧1/⇧2 zoom; Space pans.
  const rememberView = useViewportMemory();
  useZoomToListener();
  const spacePan = useSpacePan();
  // Snap to grid (2b-10), a per-device choice in the Tidy menu.
  const snapToGrid = useSnapToGrid();
  const connectAt = useEditorStore((s) => s.connectAt);
  const setEditingNode = useEditorStore((s) => s.setEditingNode);
  const setFocusedNode = useEditorStore((s) => s.setFocusedNode);
  const commitBeforeDrag = useEditorStore((s) => s.commitBeforeDrag);
  const addLinkEdge = useEditorStore((s) => s.addLinkEdge);
  const addLinkedNode = useEditorStore((s) => s.addLinkedNode);
  const addChildNode = useEditorStore((s) => s.addChildNode);
  const addRootNode = useEditorStore((s) => s.addRootNode);
  const reconnectLinkEdge = useEditorStore((s) => s.reconnectLinkEdge);
  const moveNodesBy = useEditorStore((s) => s.moveNodesBy);
  const setDropTarget = useEditorStore((s) => s.setDropTarget);
  const reparentNode = useEditorStore((s) => s.reparentNode);
  const settleBranches = useEditorStore((s) => s.settleBranches);
  const revealRequest = useEditorStore((s) => s.revealRequest);
  const { screenToFlowPosition, getInternalNode, getViewport, setCenter } = useReactFlow();
  const flowStore = useStoreApi();

  // After Undo/Redo or "Go to": if none of the ideas is on screen, glide to them (same
  // zoom). A restored idea, or one whose branch just opened, is new to React Flow and
  // measured a frame or two later — wait for that (briefly) so its real size counts.
  useEffect(() => {
    if (!revealRequest) return;
    let frame = 0;
    let waited = 0;
    const reveal = () => {
      const internals = revealRequest.ids.map((id) => getInternalNode(id));
      if (waited++ < 20 && internals.some((n) => !n?.measured.width)) {
        frame = requestAnimationFrame(reveal);
        return;
      }
      const boxes = internals.flatMap((n) => {
        if (!n) return [];
        const { x, y } = n.internals.positionAbsolute;
        return [{ x, y, width: n.measured.width ?? 0, height: n.measured.height ?? 0 }];
      });
      const viewport = getViewport();
      const { width, height, domNode } = flowStore.getState();
      // A panel over the canvas's right edge (details) or a bar along its top (Find)
      // hides what is under it.
      const canvas = domNode?.getBoundingClientRect();
      const panel = document.querySelector('[data-covers-canvas="right"]')?.getBoundingClientRect();
      const bar = document.querySelector('[data-covers-canvas="top"]')?.getBoundingClientRect();
      const coverRight = panel && canvas ? Math.max(0, canvas.right - panel.left) : 0;
      const coverTop = bar && canvas ? Math.max(0, bar.bottom - canvas.top) : 0;
      const center = revealCenter(boxes, viewport, { width, height }, { right: coverRight, top: coverTop });
      if (center) void setCenter(center.x, center.y, { zoom: viewport.zoom, duration: motionMs(300) });
    };
    frame = requestAnimationFrame(reveal);
    return () => cancelAnimationFrame(frame);
    // Only a new request (seq) should move the view, not later node edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealRequest?.seq]);

  // ── Dragging moves the whole branch; dropping onto an idea makes it the parent ──
  const dragRef = useRef<DragSession | null>(null);

  const handleNodeDragStart: OnNodeDrag<MindmapNodeType> = useCallback(
    (event, node, dragged) => {
      commitBeforeDrag(); // the drag's one undo step (followers + any re-parent ride on it)
      if (readOnly) return;
      const { nodes: all, edges: allEdges } = useEditorStore.getState();
      // Alt/Option-drag moves just the idea (or the frame), leaving its branch (or what's
      // in it) where it is. A dragged frame carries what's in it, each with its branch;
      // each rides along once, whichever way it's reached.
      const draggedIds = dragged.map((n) => n.id);
      const shown = flowStore.getState().nodeLookup;
      let followerIds: string[] = [];
      if (!event.altKey) {
        // Only what shows: a folded idea rides along with the idea it's folded into.
        const carried = frameContents(all.filter((n) => shown.has(n.id)), draggedIds);
        followerIds = [...new Set([...carried, ...dragFollowers(allEdges, [...draggedIds, ...carried])])];
      }
      const byId = new Map(all.map((n) => [n.id, n]));
      const followerStart: DragSession["followerStart"] = {};
      for (const id of followerIds) {
        const n = byId.get(id);
        if (n) followerStart[id] = { ...n.position };
      }
      dragRef.current = {
        anchorId: node.id,
        anchorStart: { ...node.position },
        followerStart,
        hidden: new Set(all.filter((n) => !shown.has(n.id)).map((n) => n.id)),
        // A frame is never dropped "under" an idea.
        single: dragged.length === 1 && !isFrame(node),
        frame: null,
        lastDelta: { x: 0, y: 0 },
        regions: rootRegions(all, allEdges, draggedIds),
      };
    },
    [commitBeforeDrag, readOnly, flowStore],
  );

  const handleNodeDrag: OnNodeDrag<MindmapNodeType> = useCallback(
    (_event, node) => {
      const session = dragRef.current;
      if (!session || node.id !== session.anchorId) return;
      session.lastDelta = { x: node.position.x - session.anchorStart.x, y: node.position.y - session.anchorStart.y };
      if (session.frame !== null) return; // one store update per frame
      session.frame = requestAnimationFrame(() => {
        session.frame = null;
        if (Object.keys(session.followerStart).length > 0) moveNodesBy(session.followerStart, session.lastDelta);
        if (!session.single) return;
        const { nodes: all, edges: allEdges } = useEditorStore.getState();
        const width = node.measured?.width ?? 0;
        const height = node.measured?.height ?? 0;
        const centre = { x: node.position.x + width / 2, y: node.position.y + height / 2 };
        setDropTarget(findDropTarget(all, allEdges, node.id, centre, session.hidden));
      });
    },
    [moveNodesBy, setDropTarget],
  );

  const handleNodeDragStop: OnNodeDrag<MindmapNodeType> = useCallback(
    (_event, node) => {
      const session = dragRef.current;
      dragRef.current = null;
      if (!session) return;
      if (session.frame !== null) cancelAnimationFrame(session.frame);
      const delta = { x: node.position.x - session.anchorStart.x, y: node.position.y - session.anchorStart.y };
      if (Object.keys(session.followerStart).length > 0) moveNodesBy(session.followerStart, delta);
      // Dragged above or below its main idea, or out to a side: that kind of branch now.
      settleBranches(session.regions);
      const targetId = useEditorStore.getState().dropTargetId;
      setDropTarget(null);
      if (!targetId || !session.single) return;
      if (reparentNode(node.id, targetId, { withinDrag: true })) {
        const target = useEditorStore.getState().nodes.find((n) => n.id === targetId);
        toast(target ? `Moved under “${shortLabel(target, 40)}”` : "Moved under that idea", {
          action: { label: "Undo", onClick: () => useEditorStore.getState().undo() },
        });
      }
    },
    [moveNodesBy, setDropTarget, reparentNode, settleBranches],
  );

  // Track where the cursor is over the canvas (in flow coordinates) so addRootNode
  // can place a new primary idea at that spot. Cleared on unmount — a stale point
  // from a previous mindmap or view must never position a node in this one.
  useEffect(() => clearLastCanvasPoint, []);

  const handlePaneMouseMove = useCallback(
    (event: React.MouseEvent) => {
      setLastCanvasPoint(screenToFlowPosition({ x: event.clientX, y: event.clientY }));
    },
    [screenToFlowPosition],
  );

  const handlePaneClick = useCallback(
    (event: React.MouseEvent) => {
      if (connecting) {
        connectAt(screenToFlowPosition({ x: event.clientX, y: event.clientY }));
        return;
      }
      // Double-clicking empty canvas creates a new primary idea right there (the
      // first click of the pair just deselects, same as a single click). detail is
      // the native click count — React Flow has no onPaneDoubleClick prop.
      if (event.detail === 2 && !readOnly) {
        addRootNode(screenToFlowPosition({ x: event.clientX, y: event.clientY }));
        return;
      }
      selectNode(null);
      // Tapping empty canvas is also the quickest way out of focus mode — no need to
      // reach for Escape or the banner's own "Exit" button first.
      setFocusedNode(null);
    },
    [connecting, connectAt, readOnly, addRootNode, screenToFlowPosition, selectNode, setFocusedNode],
  );

  // What folding hides, split from the rest (2b-19) so a drag — which only changes
  // positions — keeps it: the folded ideas' ids are compared as one string, and the
  // walk below them only re-runs when that or the lines change.
  const collapsedKey = useMemo(() => JSON.stringify(collapsedIds(nodes)), [nodes]);
  const hidden = useMemo(
    () => getHiddenIdsUnder(JSON.parse(collapsedKey) as string[], edges),
    [collapsedKey, edges],
  );
  const baseNodes = useMemo(
    () => (hidden.size === 0 ? nodes : nodes.filter((n) => !hidden.has(n.id))),
    [nodes, hidden],
  );
  // The lines handed to React Flow keep their identity through a drag too.
  const baseEdges = useMemo(() => {
    const ve = hidden.size === 0 ? edges : edges.filter((e) => !hidden.has(e.source) && !hidden.has(e.target));
    // Hierarchy edges saved before free-form links existed have no handle id at all
    // (there was only ever one source/one target handle per node back then) — default
    // them to the "right"/"left" handles that now have those explicit ids, so old
    // mindmaps keep rendering exactly where they always did.
    const normalizedEdges = ve.map((e) => {
      if (isHierarchyEdge(e)) {
        return !e.sourceHandle && !e.targetHandle ? { ...e, sourceHandle: "right", targetHandle: "left" } : e;
      }
      // Link edges (not hierarchy) can be reconnected — dragging an end onto a
      // different node — without opening that up for the structural tree edges,
      // which only ever change through the store's own actions. Per-edge
      // `reconnectable` overrides the canvas's global `edgesReconnectable={false}`.
      // "drop" only ever exists as a handle while a connection drag is in progress
      // (mindmap-node.tsx's whole-node drop target) — a handful of mindmaps saved
      // before handleConnect's guard against persisting it still have it stored,
      // which makes React Flow log a "couldn't find handle" warning on every
      // render (harmless for link edges, since floating-edge math below ignores
      // sourceHandle/targetHandle entirely, but still worth clearing on sight).
      return {
        ...e,
        sourceHandle: e.sourceHandle === "drop" ? null : e.sourceHandle,
        targetHandle: e.targetHandle === "drop" ? null : e.targetHandle,
        reconnectable: true,
      };
    });
    return normalizedEdges;
  }, [edges, hidden]);

  // Cheap second pass (kept out of the normalization memo above so it doesn't re-run
  // on every selection change): mirror the store's selection onto React Flow's
  // node.selected (so multi-drag moves the whole set together), and fade what focus
  // mode or Find leave out (lib/mindmap/dim.ts). focusedSet is the isolated node's
  // hierarchy subtree; foundSet the ideas matching Find.
  // Spoken labels (2b-20), cached per idea object: only ideas that changed get new ones.
  const labelledNodes = useMemo(() => withAriaLabels(baseNodes), [baseNodes]);
  const displayNodes = useMemo(() => {
    const selectedSet = new Set(selectedNodeIds);
    // Full store edges (not the collapse-filtered baseEdges) so the focused subtree is
    // computed against the true hierarchy even when part of it is collapsed. Edges dim
    // themselves (see mindmap-edge.tsx reading the same cached set) — only nodes need
    // their style set here.
    const focusedSet = getFocusedSubtree(edges, focusedNodeId);
    return withSelectionAndDim(labelledNodes, selectedSet, focusedSet, findMatchSet(nodes, findQuery));
  }, [labelledNodes, nodes, edges, selectedNodeIds, focusedNodeId, findQuery]);

  const handleConnect = useCallback(
    (connection: Connection) => {
      if (readOnly) return;
      // Deliberately NOT storing connection.sourceHandle/targetHandle: link edges
      // render as floating edges (anchor points derived from node rects, see
      // mindmap-edge.tsx), so stored handles are never used for drawing — and the
      // drop's targetHandle would be "drop", a handle that only exists while a
      // connection drag is in progress; persisting it leaves React Flow unable to
      // re-resolve the edge's anchors on the next node move (stale, frozen path).
      if (addLinkEdge(connection.source, connection.target)) return;
      // Refused (one connection per pair) — say why instead of silently doing nothing.
      const blocker = connectionBlocker(useEditorStore.getState().edges, connection.source, connection.target);
      if (blocker) toast(blockerMessage(blocker));
    },
    [readOnly, addLinkEdge],
  );

  const isValidConnection: IsValidConnection = useCallback(
    (connection) => connection.source !== connection.target,
    [],
  );

  // Dragging a connection out and releasing it on empty canvas (not onto another
  // node — that's handleConnect's job) spawns a new idea right where it was dropped,
  // joined to whichever node the drag started from by a link edge — dashed and
  // floating (rotates around either node as they move), matching the free-form
  // connection that created it, rather than silently becoming a fixed-anchor
  // hierarchy edge that only looks right when the new node happens to land to the
  // parent's right. Ties together "connect from anywhere" and "new idea where the
  // cursor is" into the one gesture most mind-mapping tools use to spin off a
  // related-but-independent idea.
  //
  // Which kind of idea depends on where the drag began (resolveConnectEnd): the
  // left/right "+" make a child — like clicking them, just placed where dropped —
  // while the up/down "+" and the border strips keep making a linked idea. Letting
  // go back on (or right around) the starting node does nothing.
  const handleConnectEnd: OnConnectEnd = useCallback(
    (event, connectionState) => {
      const from = connectionState.fromNode;
      if (readOnly || connectionState.isValid || !from) return;
      const point = "changedTouches" in event ? event.changedTouches[0] : event;
      const position = screenToFlowPosition({ x: point.clientX, y: point.clientY });
      const action = resolveConnectEnd(connectionState.fromHandle?.id, position, {
        x: from.internals.positionAbsolute.x,
        y: from.internals.positionAbsolute.y,
        width: from.measured?.width ?? from.width ?? 0,
        height: from.measured?.height ?? from.height ?? 0,
      });
      if (action === "child") addChildNode(from.id, position);
      else if (action === "linked") addLinkedNode(from.id, position);
    },
    [readOnly, addChildNode, addLinkedNode, screenToFlowPosition],
  );

  // Grabbing an existing link edge's endpoint and dragging it to a different node —
  // the line pivots around its other, untouched end while this happens. Only ever
  // reaches link edges: reconnectLinkEdge itself refuses hierarchy edges, and the
  // per-edge `reconnectable` flag set below only marks link edges as draggable in
  // the first place.
  const handleReconnect: OnReconnect = useCallback(
    (oldEdge, newConnection) => {
      if (readOnly) return;
      reconnectLinkEdge(oldEdge.id, newConnection.source, newConnection.target);
    },
    [readOnly, reconnectLinkEdge],
  );

  // Only link edges are selectable this way — hierarchy edges have no click-driven
  // action at all (they only change via the structural store actions), so clicking
  // one is a no-op rather than clearing whatever else was selected.
  const handleEdgeClick: EdgeMouseHandler<MindmapEdgeType> = useCallback(
    (event, edge) => {
      // While connecting, a click on a line is a near miss on an idea: ignore it.
      if (isHierarchyEdge(edge) || connecting) return;
      event.stopPropagation();
      selectEdge(edge.id);
    },
    [connecting, selectEdge],
  );

  // Right-click a link: select it and open its "Make branch" menu (2a-9).
  const handleEdgeContextMenu: EdgeMouseHandler<MindmapEdgeType> = useCallback(
    (event, edge) => {
      if (isHierarchyEdge(edge) || readOnly) return;
      event.preventDefault();
      event.stopPropagation();
      selectEdge(edge.id);
      window.dispatchEvent(new CustomEvent(OPEN_LINK_MENU_EVENT, { detail: edge.id }));
    },
    [selectEdge, readOnly],
  );

  const handleNodeClick: NodeMouseHandler = useCallback(
    (_event, node) => {
      if (connecting) connectToWithToast(node.id);
    },
    [connecting],
  );

  // Double-click a link: type its label right on the line (2b-1).
  const handleEdgeDoubleClick: EdgeMouseHandler<MindmapEdgeType> = useCallback(
    (event, edge) => {
      if (isHierarchyEdge(edge) || readOnly) return;
      event.stopPropagation();
      selectEdge(edge.id);
      window.dispatchEvent(new CustomEvent(EDIT_LINK_LABEL_EVENT, { detail: edge.id }));
    },
    [selectEdge, readOnly],
  );

  const handleNodeDoubleClick: NodeMouseHandler = useCallback(
    (event, node) => {
      if (readOnly) return;
      event.stopPropagation();
      // Recorded before the contentEditable even mounts (isEditing flips true a
      // render later) so mindmap-node.tsx can place the caret exactly where this
      // click landed once it does — see canvas-cursor.ts for why this needs to be
      // consumed once rather than just read.
      setEditClickPoint({ x: event.clientX, y: event.clientY });
      setEditingNode(node.id);
    },
    [readOnly, setEditingNode],
  );

  // Drop from outside (Finder, a browser, Notes): files become cards, a link or text
  // becomes ideas, where it's dropped. A dashed ring shows while something is over
  // the canvas. dragDepth counts enter/leave pairs, which also fire for children.
  const [dropActive, setDropActive] = useState(false);
  const dragDepth = useRef(0);
  const dropAllowed = (e: DragEvent) => !readOnly && !!endpoint && canDropOnCanvas(e.dataTransfer.types);
  const handleDragEnter = (e: DragEvent) => {
    if (!dropAllowed(e)) return;
    dragDepth.current += 1;
    setDropActive(true);
  };
  const handleDragOver = (e: DragEvent) => {
    if (!dropAllowed(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };
  const handleDragLeave = () => {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDropActive(false);
  };
  const handleDrop = (e: DragEvent) => {
    dragDepth.current = 0;
    setDropActive(false);
    if (!dropAllowed(e)) return;
    e.preventDefault();
    pasteForeign(endpoint!, e.dataTransfer, screenToFlowPosition({ x: e.clientX, y: e.clientY }));
  };

  return (
    // Right-click menus for ideas, selections and empty canvas (2b-4).
    <CanvasContextMenu endpoint={endpoint}>
    <ReactFlow
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      nodes={displayNodes}
      edges={baseEdges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onNodeClick={handleNodeClick}
      onNodeDoubleClick={handleNodeDoubleClick}
      onEdgeClick={handleEdgeClick}
      onEdgeContextMenu={handleEdgeContextMenu}
      onEdgeDoubleClick={handleEdgeDoubleClick}
      onNodeDragStart={handleNodeDragStart}
      onNodeDrag={handleNodeDrag}
      onNodeDragStop={handleNodeDragStop}
      onPaneClick={handlePaneClick}
      onPaneMouseMove={handlePaneMouseMove}
      onConnect={handleConnect}
      onConnectEnd={handleConnectEnd}
      // A press on a node's border strip that barely moves (a click, a trackpad
      // jitter) must not start a connection — and so must not spawn a linked idea
      // where it was released.
      connectionDragThreshold={CONNECTION_DRAG_THRESHOLD_PX}
      connectionLineStyle={CONNECTION_LINE_STYLE}
      onReconnect={handleReconnect}
      isValidConnection={isValidConnection}
      connectionMode={ConnectionMode.Loose}
      deleteKeyCode={null}
      // Layers are the person's (3-1): React Flow's lift on select would put a
      // selected idea above every layer, so Send to back wouldn't show until it was
      // let go. withSelectionAndDim stacks instead (stackedZ): selected above its own
      // layer only, and the idea being dragged above all.
      elevateNodesOnSelect={false}
      // While Space is held, a drag over an idea pans instead of moving it (a
      // draggable idea is "nopan" to React Flow).
      nodesDraggable={!readOnly && !spacePan}
      nodesConnectable={!readOnly}
      // React Flow drives selection now (click, Cmd/Ctrl-click to add, Shift-drag for
      // a marquee box) and reports it through onNodesChange's `select` changes, which
      // the store folds into selectedNodeIds. Plain drag still pans (selectionKeyCode
      // gates the marquee), so panning is unaffected.
      //
      // Not in connect mode (2b-2): there a click picks what to link to. React Flow
      // marks its own copy of a clicked node selected before telling the store; if the
      // store then selects the new link instead, the node object it gets back is the
      // same one, so React Flow would keep that stale "selected" mark.
      elementsSelectable={!connecting}
      selectionKeyCode="Shift"
      multiSelectionKeyCode={["Meta", "Control"]}
      edgesFocusable={false}
      edgesReconnectable={false}
      zoomOnDoubleClick={false}
      // Space is handled by useSpacePan, which has to know when it's held (see
      // nodesDraggable above).
      panActivationKeyCode={null}
      panOnScroll={spacePan}
      snapToGrid={snapToGrid}
      snapGrid={SNAP_GRID}
      minZoom={CANVAS_MIN_ZOOM}
      maxZoom={CANVAS_MAX_ZOOM}
      proOptions={{ hideAttribution: true }}
      // No fitView prop: useViewportMemory restores this device's last view of the
      // map, or fits it the same way the prop did.
      onMoveEnd={rememberView}
      className={cn(connecting && "mm-connecting", spacePan && "mm-space-pan")}
    >
      {dropActive && (
        <div
          data-drop-ring
          className="border-primary/70 bg-primary/5 pointer-events-none absolute inset-2 z-10 flex items-start justify-center rounded-xl border-2 border-dashed pt-4"
        >
          <span className="bg-background text-foreground shadow-elev-2 rounded-full px-3 py-1 text-sm">Drop to add to the map</span>
        </div>
      )}
      {/* The selected idea's floating tools (portalled into the canvas layer). */}
      <SelectionMiniToolbar />
      {/* The dots sit on multiples of the grid, so snapped ideas land on them (React
          Flow centres each dot in its tile unless offset by half the dot's size). */}
      <Background variant={BackgroundVariant.Dots} gap={SNAP_GRID} size={1} offset={0.5} />
      <Controls showInteractive={false} />
      <MiniMap
        pannable
        zoomable
        nodeColor={miniMapNodeColor}
        // Its fill/mask colours come from the theme tokens (.react-flow in
        // globals.css), so it follows dark mode on its own.
        className="shadow-elev-2"
      />
    </ReactFlow>
    </CanvasContextMenu>
  );
}
