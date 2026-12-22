import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import { applyNodeChanges, applyEdgeChanges } from "@xyflow/react";
import type { NodeChange, EdgeChange } from "@xyflow/react";

import type { MindmapNode, MindmapEdge, MindmapEdgeData, MindmapNodeData, NodeShape, NodeSize, AttachmentRecord } from "@/types/mindmap";
import { generateNodeId, generateEdgeId } from "@/lib/mindmap/id";
import { getChildIds, getHiddenIds, getParentId, getSubtreeIds, isHierarchyEdge, isRootNode } from "@/lib/mindmap/tree-utils";
import { getFocusedSubtree } from "@/lib/mindmap/focus";
import {
  boundsOf,
  buildClipboard,
  instantiate,
  MAX_MAP_EDGES,
  MAX_MAP_NODES,
  type ClipboardPayload,
} from "@/lib/mindmap/clipboard";
import {
  pickChildSide,
  countChildrenOnSide,
  settledBranches,
  sideOf,
  stackKey,
  withoutBranch,
  type BranchSide,
  type RootRegion,
} from "@/lib/mindmap/branch-side";
import { resolveNewNodeColor, resolveNewRootColor } from "@/lib/mindmap/color";
import { getLastCanvasPoint } from "@/lib/mindmap/canvas-cursor";
import { getNodeSize } from "@/lib/mindmap/node-size";
import { getTreeLayoutModes, getVerticalBranches, type VerticalSide } from "@/lib/mindmap/edge-docking";
import { makeRoom, MAKE_ROOM_GAP, type StackAxis } from "@/lib/mindmap/make-room";
import { bringToFront, isLocked, keepLockedInPlace, planRemoval, sendToBack } from "@/lib/mindmap/layers";
import { FRAME_DEFAULT_SIZE, FRAME_MAX_SIDE, frameAround, isFrame } from "@/lib/mindmap/frames";

import { connectionBlocker, planSelectedConnections, type ConnectionBlocker } from "@/lib/mindmap/connections";
import {
  DEFAULT_NODE_HEIGHT as NEW_CARD_HEIGHT,
  DEFAULT_NODE_WIDTH as NEW_CARD_WIDTH,
  NOTE_DEFAULT_COLOR,
  NOTE_DEFAULT_SIZE,
} from "@/lib/mindmap/defaults";
import { POLYGON_SHAPES, SHAPE_ASPECT, SHAPE_DEFAULT_WIDTH } from "@/lib/mindmap/shapes";
import { useHistoryStore, type HistorySnapshot } from "@/store/history-store";
import { changedNodeIds, keepCurrentCollapse } from "@/lib/mindmap/history-diff";
import { placeBranchAfter, planOutdent, planReorder, previousSiblingId } from "@/lib/mindmap/outline-ops";
import {
  canReparent,
  linkBranchOptions,
  nextChildSlot,
  childFlow,
  promoteChildrenEdges,
  reparentEdges,
} from "@/lib/mindmap/structure";
import { stableStringify } from "@/lib/mindmap/canonical-content";
import { clampEdgeLabel } from "@/lib/mindmap/edge-style";
import { canFitToText, clampFontSize } from "@/lib/mindmap/node-style";
import { alignPositions, distributePositions, withBranches, type AlignTo, type DistributeAxis, type Positions } from "@/lib/mindmap/arrange";
import { pastePatch, styleOf, withStyle, type CopiedStyle } from "@/lib/mindmap/copy-style";

// "offline": the browser reports no network — edits are queued locally and sent on reconnect.
// "blocked": the server refused the content itself (400 invalid / 413 too large);
// retrying the same content can't succeed, so autosave waits for the next edit.
export type SaveStatus = "idle" | "saving" | "saved" | "error" | "offline" | "blocked";


const STYLE_KEYS = ["color", "textColor", "size", "fontSize", "shape", "icon", "bold", "align"] as const;
export type NodeStylePatch = Partial<Pick<MindmapNodeData, (typeof STYLE_KEYS)[number]>>;

// What updateLinkEdge may change — only how a link looks, never what it joins.
const LINK_LOOK_KEYS = ["label", "startMarker", "endMarker", "line", "colorOverride"] as const;
export type LinkEdgePatch = Partial<Pick<MindmapEdgeData, (typeof LINK_LOOK_KEYS)[number]>>;

interface EditorState {
  mindmapId: string | null;
  title: string;
  nodes: MindmapNode[];
  edges: MindmapEdge[];
  // The "primary" selected node — the last one selected, used by every single-node
  // action (add child, change color, open inspector). Always the last entry of
  // selectedNodeIds, or null when nothing is selected.
  selectedNodeId: string | null;
  // Every selected node (1 for a normal click, many for a marquee/Cmd-click). The
  // canvas mirrors this onto React Flow's node.selected so multi-drag moves them all
  // together; bulk actions (delete/color) operate over the whole set.
  selectedNodeIds: string[];
  // Set by Undo/Redo: the canvas pans to these ideas if none of them is on screen.
  // `seq` changes on every request so the same ids can be revealed twice.
  revealRequest: { ids: string[]; seq: number } | null;
  // Selected link edge, if any — mutually exclusive with selectedNodeId (selecting
  // one clears the other). Only ever a link edge; hierarchy edges aren't selectable
  // through this, since they only change via the structural actions above.
  selectedEdgeId: string | null;
  // The node currently isolated in focus mode (its subtree stays fully lit while the
  // rest of the canvas dims), or null. A view state like inspectorNodeId — not part
  // of undo/dirty tracking.
  focusedNodeId: string | null;
  // Connect mode (2b-2): "link this idea to the next thing I click". View state only
  // (never saved, never an undo step); undo, loading and replacing content end it.
  connectFromId: string | null;
  editingNodeId: string | null;
  // Which node's inspector panel (note/task/attachments) is open, if any — a view
  // toggle like editingNodeId, not content, so it's not part of undo/dirty tracking.
  inspectorNodeId: string | null;
  // True for a share link with VIEW permission — canvas renders but nothing mutates.
  readOnly: boolean;

  // All attachments for the current mindmap (every node's, flat) — fetched once on
  // load rather than per-node, so any node can cheaply look up its own image
  // thumbnail without a chatty per-node request. Not history/dirty-tracked: uploads
  // and deletes persist to the server immediately, independent of the content
  // autosave cycle (same reasoning as readOnly/saveStatus above).
  attachments: AttachmentRecord[];

  // Bumped by every content-affecting mutation (not selection/editing-focus changes).
  // autosave.ts subscribes to this specifically so it can debounce "time since the
  // last real edit" instead of "time since the last store update of any kind."
  revision: number;
  dirty: boolean;
  saveStatus: SaveStatus;
  lastSyncedUpdatedAt: string | null;

  loadMindmap: (input: {
    id: string;
    title: string;
    nodes: MindmapNode[];
    edges: MindmapEdge[];
    updatedAt: string;
    readOnly?: boolean;
  }) => void;

  onNodesChange: (changes: NodeChange<MindmapNode>[]) => void;
  onEdgesChange: (changes: EdgeChange<MindmapEdge>[]) => void;
  commitBeforeDrag: () => void;
  // The text size a corner drag ends with (2b-8). Part of that drag's undo step
  // (commitBeforeDrag ran when it started), so it records no history of its own.
  setResizedFontSize: (id: string, fontSize: number) => void;
  // "Fit to text": a resized idea or text box goes back to wrapping its text —
  // width and height cleared, its text size kept. One undo step; false if nothing to do.
  fitNodeToText: (id: string) => boolean;

  selectNode: (id: string | null) => void;
  // Replaces the whole selection set (React Flow's marquee/Cmd-click produce these
  // via the canvas). Empty array clears the selection.
  setSelectedNodeIds: (ids: string[]) => void;
  selectEdge: (id: string | null) => void;
  setFocusedNode: (id: string | null) => void;
  startConnecting: (fromId: string) => boolean;
  cancelConnecting: () => void;
  // The idea clicked while connecting: links it (one undo step), ends connect mode and
  // selects the new link (ready for a label). Clicking the idea itself just ends it;
  // a pair that's already connected stays in connect mode so another can be picked.
  connectTo: (targetId: string) => { edgeId?: string; blocked?: ConnectionBlocker };
  // Empty canvas clicked while connecting: a new idea there, linked to it.
  connectAt: (position: { x: number; y: number }) => string | null;
  // Take the user to an idea (2b-3 connections list; 2b-5 Find): open any collapsed
  // branch it's hidden in, leave focus mode if it's outside the focused branch, select
  // it, and glide to it if it's off screen. Opening branches isn't an undo step (no
  // expand/collapse is). False when there's no such idea.
  revealNode: (id: string) => boolean;
  setEditingNode: (id: string | null) => void;
  setInspectorNode: (id: string | null) => void;
  // One undo step per rename (the header calls this once, when editing ends).
  // `undoable: false` is for restoring a title that isn't a user edit (crash recovery).
  setTitle: (title: string, options?: { undoable?: boolean }) => void;
  updateNodeLabel: (id: string, label: string) => void;
  /**
   * Several ideas' labels at once, as one step to undo (3z: text converted from Zawgyi).
   * Ideas gone, or already reading so, are skipped; returns how many changed.
   */
  relabelNodes: (labels: Record<string, string>) => number;
  updateNodeColor: (id: string, color: string) => void;
  updateNodeShape: (id: string, shape: MindmapNodeData["shape"]) => void;
  updateNodeSize: (id: string, size: MindmapNodeData["size"]) => void;
  updateNodeFontSize: (id: string, fontSize: MindmapNodeData["fontSize"]) => void;
  // Any mix of a node's look (colour, text colour, size, text size, shape, icon) in
  // one undo step; a no-op (no history, no save) when nothing actually changes. The
  // single-field updaters above are shorthands for it.
  updateNodeStyle: (id: string, patch: NodeStylePatch) => void;
  // Copy Style / Paste Style (2b-11). The copied look stays while this window is
  // open, across maps; it isn't saved and isn't part of undo.
  copiedStyle: CopiedStyle | null;
  // Takes the look of the selected idea (the last one picked, if several) — false
  // when nothing showing is selected.
  copyStyle: () => boolean;
  // Puts the copied look on every selected idea that's showing, as one undo step.
  // Returns how many changed (0: nothing to paste, nothing different, or view-only).
  pasteStyle: () => number;
  updateNodeIcon: (id: string, icon: MindmapNodeData["icon"]) => void;
  updateNodeNote: (id: string, note: string) => void;
  updateNodeTask: (id: string, task: MindmapNodeData["task"]) => void;
  toggleCollapsed: (id: string) => void;
  // Open or close these ideas' branches at once (2b-9: Expand all / Collapse all and
  // their toast's Undo). Like toggleCollapsed, not an undo step. Returns how many changed.
  setCollapsed: (ids: string[], collapsed: boolean) => number;
  // Bulk operations over the whole current selection (selectedNodeIds), each a single
  // undo step. Color applies to every selected node; delete removes each node with its
  // subtree.
  updateSelectedNodesColor: (color: string) => void;
  deleteSelectedNodes: () => DeleteResult;

  // `at` overrides the usual computed offset-from-parent position — used when a
  // child is spawned by dragging a connection out to empty canvas, so it lands where
  // the user dropped it rather than in the fixed grid spot. `forcedSide` overrides
  // the usual alternate/inherit side rule instead — used by the directional arrow
  // buttons, where "add to the left" should always mean left, full stop.
  addChildNode: (
    parentId: string,
    at?: { x: number; y: number },
    forcedSide?: BranchSide,
  ) => string | null;
  addSiblingNode: (nodeId: string) => string | null;
  // The four directional arrow buttons shown on a selected node. Left/right forces a
  // hierarchy child onto that explicit side (overriding the usual auto-placement).
  // Up/down on an idea card: a sibling above/below; on a main idea reading left-right,
  // a vertical branch growing up/down (3-4) — or with `inStack` (⇧⌘↑/↓), a first/last
  // child in its list, as before 3-4. Other kinds: a linked note in that direction.
  addDirectionalNode: (
    nodeId: string,
    direction: "up" | "down" | "left" | "right",
    options?: { inStack?: boolean },
  ) => string | null;
  // After a drag (3-4): each main idea's child that was dragged into a different
  // region around its main idea (rootRegions at the drag's start) becomes that kind of
  // branch — above or below: a vertical branch; beside: a side branch. Part of the
  // drag's undo step.
  settleBranches: (startRegions: Record<string, RootRegion>) => void;
  // A new idea card right before/after refId among its parent's children (null for a
  // root, which has no siblings): one undo step, selected and in edit mode.
  insertSibling: (refId: string, where: "before" | "after") => string | null;
  // A new independent primary idea — no parent edge. Also the fallback target when
  // addSiblingNode is called on a root (a root's "sibling" is a new root).
  // `at` is a flow-coordinate point to center the new idea on (e.g. a double-clicked
  // pane position); when omitted, falls back to the cursor's last tracked canvas
  // position, and only then to a computed spot below the existing content.
  // `afterId`: list it right after that main idea (outline / export order).
  addRootNode: (at?: { x: number; y: number }, options?: { afterId?: string }) => string | null;
  // A free-form relationship line between any two nodes (including across separate
  // primary ideas), drawn by dragging between handles — distinct from a hierarchy edge
  // and ignored by layout/export/subtree-delete. Returns the new edge's id, or null if
  // rejected (self-loop, missing node, duplicate pair, or readOnly).
  addLinkEdge: (source: string, target: string, sourceHandle?: string | null, targetHandle?: string | null) => string | null;
  // A brand-new node connected to fromNodeId by a link edge (dashed, floating —
  // rotates around either node as they move), not a hierarchy edge — used when
  // dragging a connection out and releasing it on empty canvas, so the result
  // matches the free-form nature of the drag that created it rather than silently
  // becoming a strict parent/child relationship. Returns the new node's id, or null
  // if rejected (missing source node, or readOnly).
  addLinkedNode: (fromNodeId: string, position: { x: number; y: number }) => string | null;
  // "Connect selected": links each selected idea to the primary (last-selected) one —
  // for two, a single link — skipping pairs already connected. One undo step;
  // returns how many links were added.
  connectSelectedNodes: () => number;
  // A standalone file node placed on the canvas — parentless, like a root. `label`
  // is the original filename, kept for the outline view/exports. `isImage` (the
  // upload's mime type, checked by the caller) decides which of the two render
  // treatments it gets: imageOnly (full image preview, once the attachment upload
  // completes) or fileOnly (a compact icon + filename chip) — both share this one
  // action/entry point, generalized from the image-only original. `at` centers it
  // on a point (cursor/viewport), else falls back to the same computed spot
  // addRootNode uses.
  addFileNode: (label: string, isImage: boolean, at?: { x: number; y: number }) => string | null;
  // A standalone free-floating text node (textOnly) — parentless like a root,
  // rendered as just its bare label with no card chrome. Unlike addFileNode, this
  // selects straight into edit mode since there's real text to type immediately.
  // `at` centers it on a point (cursor/viewport), else falls back to the same
  // computed spot addRootNode uses.
  addTextNode: (at?: { x: number; y: number }) => string | null;
  // A standalone sticky note (sticky) — parentless like a root, rendered as a solid
  // color block (its own `color`, full-bleed) with no card border/shadow. Selects
  // straight into edit mode, same as addTextNode. `at` centers it on a point
  // (cursor/viewport), else falls back to the same computed spot addRootNode uses.
  addStickyNote: (at?: { x: number; y: number }) => string | null;
  // A standalone shape (Insert ▸ Shapes): a parentless idea in that shape, centred
  // on the point, selected and ready to type into. "rounded" is the plain card.
  addShapeNode: (shape: NodeShape, at?: { x: number; y: number }) => string | null;
  // Insert ▸ Frame / ⌘⌥G (3-3): a frame around the selected ideas, or an empty one
  // centred on `at` when nothing is selected — its title open for typing.
  addFrame: (at?: { x: number; y: number }) => string | null;
  removeLinkEdge: (edgeId: string) => void;
  // Changes how a link looks (2b-1): its label, arrowheads, solid/dashed line,
  // colour. A key set to undefined (or an empty label) goes back to the default.
  // One undo step; false when nothing changed or it isn't a link.
  updateLinkEdge: (edgeId: string, patch: LinkEdgePatch) => boolean;
  // Re-targets an existing link edge's endpoints (dragging one end to a different
  // node) — never applies to hierarchy edges, which only change via the structural
  // actions above.
  reconnectLinkEdge: (edgeId: string, newSource: string, newTarget: string) => void;
  deleteNodeAndSubtree: (nodeId: string) => DeleteResult;
  // Delete just these ideas; each one's children move up to its parent (or become
  // primary ideas). One undo step.
  deleteNodesOnly: (nodeIds: string[]) => DeleteResult;
  // Make `id` a child of `newParentId` — its whole branch moves to the parent's next
  // child slot — or, with null, a primary idea where it is. Refuses loops and no-ops
  // (returns false). One undo step, or none `withinDrag` (the drag already made one).
  reparentNode: (id: string, newParentId: string | null, options?: { withinDrag?: boolean }) => boolean;
  // Turn the plain link `edgeId` into a branch line from `parentId` (one of its ends)
  // to the other end. Refuses a loop, and a child that already has a parent unless
  // `move` says to move it. Positions stay. One undo step.
  convertLinkToHierarchy: (edgeId: string, parentId: string, options?: { move?: boolean }) => boolean;
  // Make the idea (with its branch) a primary idea, where it is. One undo step.
  detachFromParent: (id: string) => boolean;
  // Outline keys (2a-10), each one undo step, false when there's nothing to do:
  // Tab — becomes the last child of the idea above it at the same level (opened if
  // collapsed); Shift+Tab — out one level, right after its old parent; Alt+Up/Down —
  // swaps places with the idea above/below at the same level.
  indentNode: (id: string) => boolean;
  outdentNode: (id: string) => boolean;
  moveSibling: (id: string, dir: "up" | "down") => boolean;
  // Children follow a dragged parent (mindmap-canvas): puts each of these ideas at
  // its start position + delta. No undo step of its own — the drag made one.
  moveNodesBy: (start: Record<string, { x: number; y: number }>, delta: { x: number; y: number }) => void;
  // The idea a dragged idea would join if dropped now (it shows a ring + "Move here").
  dropTargetId: string | null;
  setDropTarget: (id: string | null) => void;
  // Cmd+D on one idea under a parent (kept for older callers): duplicateSelection([id]).
  duplicateSubtree: (nodeId: string) => string | null;
  // Copies of these ideas (default: the selection), each with everything hanging off
  // it: one under a parent goes right after the original; main ideas and free items
  // go just below. Works on any kind. One undo step; the copies end up selected.
  duplicateSelection: (ids?: string[]) => PasteResult;
  // Puts copied ideas into the map: as children of `parentId` when given, else free —
  // centred on `at`, the pointer, or next to where they were. One undo step.
  pasteNodes: (payload: ClipboardPayload, options?: { parentId?: string | null; at?: { x: number; y: number } | null }) => PasteResult;
  // Removes the selection (with its branches) and returns what Copy would have put on
  // the clipboard. One undo step.
  cutSelected: () => ClipboardPayload | null;
  // Every idea that's showing (inside focus mode: that branch). Also on view-only maps.
  selectAll: () => number;
  // `mode` (when given) is stamped onto every affected root's data.layout in the same
  // step, so branch lines dock the way that layout reads (see edge-docking.ts).
  applyLayout: (positions: Record<string, { x: number; y: number }>, mode?: "LR" | "TB" | "radial") => void;
  // Arrange (2b-10): line the selected ideas up, or space them evenly (3+). Each is
  // one undo step; each moved idea's branch goes along. False when nothing moved.
  alignSelected: (to: AlignTo) => boolean;
  distributeSelected: (axis: DistributeAxis) => boolean;
  // Lock and layers (3-1). Each is one undo step. setLocked returns how many changed;
  // bringToFront/sendToBack false when the ideas already are (see lib/mindmap/layers).
  setLocked: (ids: string[], locked: boolean) => number;
  bringToFront: (ids: string[]) => boolean;
  sendToBack: (ids: string[]) => boolean;
  // Wholesale swap for import — unlike loadMindmap, this is a real edit: it commits
  // history (so import is one Undo away) and marks the canvas dirty for autosave,
  // rather than treating the new content as "just synced from the server."
  // `title` (a version restore) joins the same undo step.
  replaceContent: (nodes: MindmapNode[], edges: MindmapEdge[], title?: string) => void;
  // Wholesale swap from a remote collaborator's edit (via the Liveblocks bridge).
  // Deliberately does NOT commit history, unlike replaceContent — a local Cmd+Z should
  // only ever undo this browser's own actions, never a peer's edit that just arrived.
  // Enforcing that isn't just "don't commit": every entry already sitting in the undo
  // stack predates this remote content, so popping one back onto the canvas would
  // silently erase it. There's no per-operation attribution to separate "the peer's
  // change" from "my own prior changes" within a single snapshot, so the stack is
  // cleared outright rather than leaving stale entries that look undoable but aren't
  // actually safe to restore — the very next local edit commits a fresh baseline that
  // already includes this remote content, and undo works normally again from there.
  // A view-only visitor gets collaborators' edits live too (3w-2) — shown, but never
  // theirs to undo or save: no history, revision or dirty.
  applyRemoteContent: (nodes: MindmapNode[], edges: MindmapEdge[]) => void;
  // A collaborator's rename (3w-2), same rules as applyRemoteContent: not undoable here,
  // and it clears this tab's undo (every entry holds the old title); saved by whichever
  // tab saves; for a view-only visitor, only shown.
  applyRemoteTitle: (title: string) => void;

  undo: () => void;
  redo: () => void;

  setAttachments: (attachments: AttachmentRecord[]) => void;
  addAttachment: (attachment: AttachmentRecord) => void;
  removeAttachmentRecord: (attachmentId: string) => void;

  markSaving: () => void;
  markSaved: (updatedAt: string, savedRevision: number) => void;
  markSaveError: () => void;
}

// Roughly half a default node's rendered size (min-width 120px, ~42px tall), so a
// node created "at" a point appears centered on it, not hanging off to the lower-right.
// Exported for the unit tests that assert cursor-relative placement.
export const ROOT_AT_CURSOR_OFFSET = { x: 60, y: 21 };

// Where a new standalone item of size w×h goes: centred on the point it was asked
// for (or the last pointer position on the canvas), else below everything.
function standalonePosition(
  nodes: MindmapNode[],
  at: { x: number; y: number } | undefined,
  w: number,
  h: number,
): { x: number; y: number } {
  const cursor = at ?? getLastCanvasPoint();
  if (cursor) return { x: cursor.x - w / 2, y: cursor.y - h / 2 };
  const minX = nodes.length > 0 ? Math.min(...nodes.map((n) => n.position.x)) : 0;
  const maxY = nodes.length > 0 ? Math.max(...nodes.map((n) => n.position.y)) : 0;
  return { x: minX, y: maxY + 160 };
}

// Fallback rendered height per size preset, used only when a reference node hasn't
// been measured yet (React Flow's ResizeObserver fills in node.measured after first
// render, which covers every realistic case here — the reference node was already on
// screen for the user to select it). Roughly matches each preset's real card height
// plus its own internal padding.
const DEFAULT_NODE_HEIGHT: Record<NodeSize, number> = { small: 40, medium: 56, large: 88 };

function computeChildPosition(parent: MindmapNode, side: BranchSide, siblingsOnSameSide: number) {
  const horizontalGap = 240;
  const verticalGap = 70;
  const sign = side === "right" ? 1 : -1;
  return {
    x: parent.position.x + sign * horizontalGap,
    y: parent.position.y + siblingsOnSameSide * verticalGap,
  };
}

// The "+" on the side of a (non-root) node that points back at its own parent: the
// usual sideways step would drop the new child onto the grandparent's branch, so it
// goes directly below the node instead (stacked under any already placed there).
function facesOwnParent(nodes: MindmapNode[], edges: MindmapEdge[], node: MindmapNode, side: BranchSide) {
  const parentId = getParentId(edges, node.id);
  const parent = parentId ? nodes.find((n) => n.id === parentId) : undefined;
  return parent ? sideOf(parent, node) === side : false;
}

function positionBelow(nodes: MindmapNode[], edges: MindmapEdge[], node: MindmapNode) {
  const height = node.measured?.height ?? node.height ?? DEFAULT_NODE_HEIGHT[node.data.size ?? "medium"];
  const stacked = edges.filter((e) => {
    if (e.source !== node.id || !isHierarchyEdge(e)) return false;
    const child = nodes.find((n) => n.id === e.target);
    return child ? child.position.x === node.position.x && child.position.y > node.position.y : false;
  }).length;
  return { x: node.position.x, y: node.position.y + height + 24 + stacked * 70 };
}

// ── Structural insertion (up/down "+" on idea cards, Enter, Cmd/Ctrl+Arrow) ──────────

function nodeExtent(node: MindmapNode, axis: StackAxis): number {
  return axis === "y"
    ? (node.height ?? node.measured?.height ?? DEFAULT_NODE_HEIGHT[node.data.size ?? "medium"])
    : (node.width ?? node.measured?.width ?? NEW_CARD_WIDTH);
}

// Siblings stack vertically in left-right (and radial) trees, horizontally in
// top-to-bottom ones — "before/after" follows the stack.
function stackAxis(nodes: MindmapNode[], edges: MindmapEdge[], nodeId: string): StackAxis {
  return getTreeLayoutModes(nodes, edges).get(nodeId) === "TB" ? "x" : "y";
}

const STACK_GAP = 24;
// Root first/last child: one sibling pitch beyond the current end of that side's stack.
const ROOT_STACK_PITCH = 90;

interface Insertion {
  nodes: MindmapNode[];
  edges: MindmapEdge[];
  id: string;
}

/**
 * A new idea card inserted right before/after `refId` among its parent's children:
 * placed in line with it (24px clear of it — and, before it, 16px clear of the
 * previous sibling), with every later same-side sibling and its subtree moved along
 * just enough to fit (makeRoom). The node and its hierarchy edge are spliced next to
 * the reference's own, so the outline, exports and Tidy keep this order.
 */
function planSiblingInsert(
  nodes: MindmapNode[],
  edges: MindmapEdge[],
  refId: string,
  where: "before" | "after",
): Insertion | null {
  const ref = nodes.find((n) => n.id === refId);
  const parentId = getParentId(edges, refId);
  const parent = parentId ? nodes.find((n) => n.id === parentId) : undefined;
  if (!ref || !parentId || !parent) return null;

  const axis = stackAxis(nodes, edges, refId);
  const newSize = axis === "y" ? NEW_CARD_HEIGHT : NEW_CARD_WIDTH;
  const refStart = ref.position[axis];
  const vertical = getVerticalBranches(nodes, edges);
  const ownStack = stackKey(vertical, ref, parent, axis);
  const stack = getChildIds(edges, parentId)
    .map((id) => nodes.find((n) => n.id === id))
    .filter((n): n is MindmapNode => !!n && stackKey(vertical, n, parent, axis) === ownStack);

  let insertAt: number;
  let laterIds: string[];
  if (where === "after") {
    insertAt = refStart + nodeExtent(ref, axis) + STACK_GAP;
    laterIds = stack.filter((n) => n.id !== refId && n.position[axis] > refStart).map((n) => n.id);
  } else {
    const previous = stack
      .filter((n) => n.id !== refId && n.position[axis] < refStart)
      .sort((a, b) => b.position[axis] - a.position[axis])[0];
    const desired = refStart - newSize - STACK_GAP;
    insertAt = previous
      ? Math.max(desired, previous.position[axis] + nodeExtent(previous, axis) + MAKE_ROOM_GAP)
      : desired;
    laterIds = stack.filter((n) => n.position[axis] >= refStart).map((n) => n.id);
  }

  const id = generateNodeId();
  const newNode: MindmapNode = {
    id,
    type: "mindmapNode",
    position: axis === "y" ? { x: ref.position.x, y: insertAt } : { x: insertAt, y: ref.position.y },
    data: {
      label: "",
      color: resolveNewNodeColor(nodes, edges, parentId),
      // Next to a vertical branch (3-4): another one, in the same row.
      ...(ref.data.branch && vertical.has(refId) ? { branch: ref.data.branch } : {}),
    },
  };
  const newEdge: MindmapEdge = { id: generateEdgeId(parentId, id), type: "mindmapEdge", source: parentId, target: id };

  const nextNodes = [...makeRoom(nodes, edges, laterIds, insertAt, newSize, axis)];
  const nodeIndex = nextNodes.findIndex((n) => n.id === refId);
  nextNodes.splice(where === "before" ? nodeIndex : nodeIndex + 1, 0, newNode);
  const nextEdges = [...edges];
  const edgeIndex = nextEdges.findIndex((e) => isHierarchyEdge(e) && e.target === refId);
  nextEdges.splice(where === "before" ? edgeIndex : edgeIndex + 1, 0, newEdge);

  return { nodes: nextNodes, edges: nextEdges, id };
}

/**
 * Up/down on a root: a new FIRST (up) or LAST (down) child, at the top/bottom end of
 * its stack of branches (left-right trees), or the left/right end of the row
 * (top-to-bottom trees).
 */
function planRootEndChild(
  nodes: MindmapNode[],
  edges: MindmapEdge[],
  rootId: string,
  end: "first" | "last",
): Insertion | null {
  const root = nodes.find((n) => n.id === rootId);
  if (!root) return null;

  const axis = stackAxis(nodes, edges, rootId);
  // Its list is its side branches: vertical ones (3-4) are rows of their own.
  const vertical = getVerticalBranches(nodes, edges);
  const children = getChildIds(edges, rootId)
    .filter((id) => !vertical.has(id))
    .map((id) => nodes.find((n) => n.id === id))
    .filter((n): n is MindmapNode => !!n);
  // "First/last" is read off the stack the user can see: when every branch is on one
  // side, that side; only a two-sided (or empty) root falls back to the balancing rule.
  const usedSides = new Set(children.map((n) => sideOf(n, root)));
  const side = usedSides.size === 1 ? [...usedSides][0] : pickChildSide(nodes, edges, rootId);
  const stack = children.filter((n) => axis === "x" || sideOf(n, root) === side);

  let position: { x: number; y: number };
  if (stack.length === 0) {
    const beside = computeChildPosition(root, side, 0);
    position =
      axis === "y"
        ? { x: beside.x, y: root.position.y + (end === "first" ? -ROOT_STACK_PITCH : ROOT_STACK_PITCH) }
        : { x: root.position.x, y: root.position.y + nodeExtent(root, "y") + ROOT_STACK_PITCH };
  } else {
    const sorted = [...stack].sort((a, b) => a.position[axis] - b.position[axis]);
    const anchor = end === "first" ? sorted[0] : sorted[sorted.length - 1];
    const pitch = axis === "y" ? ROOT_STACK_PITCH : NEW_CARD_WIDTH + STACK_GAP;
    const along =
      end === "first"
        ? anchor.position[axis] - pitch
        : anchor.position[axis] + Math.max(pitch, nodeExtent(anchor, axis) + STACK_GAP);
    position = axis === "y" ? { x: anchor.position.x, y: along } : { x: along, y: anchor.position.y };
  }

  const id = generateNodeId();
  const newNode: MindmapNode = {
    id,
    type: "mindmapNode",
    position,
    data: { label: "", color: resolveNewNodeColor(nodes, edges, rootId) },
  };
  const newEdge: MindmapEdge = { id: generateEdgeId(rootId, id), type: "mindmapEdge", source: rootId, target: id };

  const nextEdges = [...edges];
  const firstChildEdge = nextEdges.findIndex((e) => isHierarchyEdge(e) && e.source === rootId);
  if (end === "first" && firstChildEdge !== -1) nextEdges.splice(firstChildEdge, 0, newEdge);
  else nextEdges.push(newEdge);

  return { nodes: [...nodes, newNode], edges: nextEdges, id };
}

// Gap between a main idea and its first vertical branch (Tidy's own generation gap is
// larger; Tidy evens it out).
const VERTICAL_BRANCH_GAP = 80;
// Between neighbours in a row of vertical branches (Tidy's sibling gap).
const VERTICAL_ROW_GAP = 46;

/**
 * Up/down on a main idea reading left-right (3-4): a new vertical branch, growing up or
 * down from it — centred over/under the main idea when it's the first that way, else
 * at the end of that row (past the whole branches already there), lined up on the side
 * facing the main idea. Listed after the main idea's other children.
 */
function planVerticalBranch(
  nodes: MindmapNode[],
  edges: MindmapEdge[],
  rootId: string,
  side: VerticalSide,
): Insertion | null {
  const root = nodes.find((n) => n.id === rootId);
  if (!root) return null;
  const vertical = getVerticalBranches(nodes, edges);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const row = getChildIds(edges, rootId)
    .filter((id) => vertical.get(id) === side)
    .map((id) => byId.get(id))
    .filter((n): n is MindmapNode => !!n);
  const r = getNodeSize(root);

  let position: { x: number; y: number };
  if (row.length === 0) {
    position = {
      x: root.position.x + (r.width - NEW_CARD_WIDTH) / 2,
      y: side === "up" ? root.position.y - VERTICAL_BRANCH_GAP - NEW_CARD_HEIGHT : root.position.y + r.height + VERTICAL_BRANCH_GAP,
    };
  } else {
    const far = Math.max(
      ...row
        .flatMap((n) => getSubtreeIds(edges, n.id))
        .map((id) => byId.get(id))
        .filter((n): n is MindmapNode => !!n)
        .map((n) => n.position.x + getNodeSize(n).width),
    );
    position = {
      x: far + VERTICAL_ROW_GAP,
      y:
        side === "up"
          ? Math.max(...row.map((n) => n.position.y + getNodeSize(n).height)) - NEW_CARD_HEIGHT
          : Math.min(...row.map((n) => n.position.y)),
    };
  }

  const id = generateNodeId();
  const newNode: MindmapNode = {
    id,
    type: "mindmapNode",
    position,
    data: { label: "", color: resolveNewNodeColor(nodes, edges, rootId), branch: side },
  };
  const newEdge: MindmapEdge = { id: generateEdgeId(rootId, id), type: "mindmapEdge", source: rootId, target: id };
  return { nodes: [...nodes, newNode], edges: [...edges, newEdge], id };
}

// Text boxes, stickies, images and files keep their original up/down behaviour (a
// linked note in that direction); only idea cards treat up/down as tree structure.
function isIdeaCard(node: MindmapNode): boolean {
  const d = node.data;
  return !d.textOnly && !d.sticky && !d.imageOnly && !d.fileOnly;
}

// What a paste or duplicate did; `files` lists the pictures/files to copy for the new
// ideas (the server makes the copies — see copyFilesInto).
export type PasteResult =
  | { ok: true; topIds: string[]; idMap: Map<string, string>; parentId: string | null; files: { attachmentId: string; nodeId: string }[] }
  | { ok: false; reason: "read-only" | "nothing" | "too-many" };

/** What a delete did: the chosen ideas that went, and locked ideas that stayed (3-1). */
export interface DeleteResult {
  removed: number;
  kept: number;
}
const NOTHING_DELETED: DeleteResult = { removed: 0, kept: 0 };

const DUPLICATE_GAP = 40;
const PASTE_NUDGE = 24;

function fitsInMap(nodes: MindmapNode[], edges: MindmapEdge[], add: { nodes: number; edges: number }): boolean {
  return nodes.length + add.nodes <= MAX_MAP_NODES && edges.length + add.edges <= MAX_MAP_EDGES;
}

function filesFor(payload: ClipboardPayload, idMap: Map<string, string>) {
  return payload.files
    .filter((f) => idMap.has(f.nodeId))
    .map((f) => ({ attachmentId: f.id, nodeId: idMap.get(f.nodeId)! }));
}

function shiftIds(nodes: MindmapNode[], ids: Set<string>, dx: number, dy: number): MindmapNode[] {
  if (dx === 0 && dy === 0) return nodes;
  return nodes.map((n) => (ids.has(n.id) ? { ...n, position: { x: n.position.x + dx, y: n.position.y + dy } } : n));
}

function commitHistory(nodes: MindmapNode[], edges: MindmapEdge[]) {
  useHistoryStore.getState().commit({ nodes, edges, title: useEditorStore.getState().title });
}

// Undo/Redo land here: keep the user's open/closed branches, select what changed so
// they can see it, and ask the canvas to bring it into view (revealRequest).
function applyHistorySnapshot(
  restored: HistorySnapshot,
  state: Pick<EditorState, "nodes" | "edges" | "title" | "revision" | "revealRequest" | "inspectorNodeId">,
): Partial<EditorState> {
  const nodes = keepCurrentCollapse(restored.nodes, state.nodes);
  const changed = changedNodeIds({ nodes: state.nodes, edges: state.edges }, { nodes, edges: restored.edges });
  return {
    nodes,
    edges: restored.edges,
    title: restored.title ?? state.title,
    selectedNodeId: changed.length > 0 ? changed[changed.length - 1] : null,
    selectedNodeIds: changed,
    selectedEdgeId: null,
    editingNodeId: null,
    // The details panel stays open on an idea that's still there (2b-3: × a connection
    // in the panel, then Undo, shouldn't close the panel you're working in).
    inspectorNodeId: nodes.some((n) => n.id === state.inspectorNodeId) ? state.inspectorNodeId : null,
    focusedNodeId: null,
    connectFromId: null,
    revealRequest: changed.length > 0 ? { ids: changed, seq: (state.revealRequest?.seq ?? 0) + 1 } : state.revealRequest,
    dirty: true,
    revision: state.revision + 1,
  };
}

// Arrange (2b-10): the selected ideas that are showing move where `plan` puts them,
// their branches along with them, as one undo step (applyLayout).
// Bring to front / Send to back (3-1): the new layers as one undo step.
function setLayers(layers: Record<string, number> | null): boolean {
  const state = useEditorStore.getState();
  if (state.readOnly || !layers) return false;
  commitHistory(state.nodes, state.edges);
  useEditorStore.setState((s) => ({
    nodes: s.nodes.map((n) => (n.id in layers ? { ...n, zIndex: layers[n.id] } : n)),
    dirty: true,
    revision: s.revision + 1,
  }));
  return true;
}

function arrangeSelected(plan: (nodes: MindmapNode[], ids: string[]) => Positions): boolean {
  const { nodes, edges, selectedNodeIds, readOnly, applyLayout } = useEditorStore.getState();
  if (readOnly) return false;
  const hidden = getHiddenIds(nodes, edges);
  // Frames (3-3) are left out: a frame lined up with ideas would leave what's in it.
  const frames = new Set(nodes.filter(isFrame).map((n) => n.id));
  const ids = selectedNodeIds.filter((id) => !hidden.has(id) && !frames.has(id));
  const locked = new Set(nodes.filter(isLocked).map((n) => n.id));
  // A locked idea still counts for where the others line up — it just doesn't move.
  const moved = Object.fromEntries(Object.entries(plan(nodes, ids)).filter(([id]) => !locked.has(id)));
  if (Object.keys(moved).length === 0) return false;
  applyLayout(withBranches(nodes, edges, ids, moved));
  return true;
}

// 3-1: a locked idea keeps its place and size whatever an edit does around it. Every
// action's `set` goes through this; only those that swap the whole content (load,
// undo/redo, import, a collaborator's edit) write with `rawSet`.
type EditorSet = (partial: Partial<EditorState> | ((state: EditorState) => Partial<EditorState>)) => void;
function lockGuard(rawSet: (fn: (state: EditorState) => Partial<EditorState>) => void): EditorSet {
  return (partial) =>
    rawSet((state) => {
      const next = typeof partial === "function" ? partial(state) : partial;
      if (!next.nodes || next.nodes === state.nodes) return next;
      const nodes = keepLockedInPlace(state.nodes, next.nodes);
      return nodes === next.nodes ? next : { ...next, nodes };
    });
}

export const useEditorStore = create<EditorState>()(
  subscribeWithSelector((rawSet, get) => {
    const set = lockGuard(rawSet);
    return {
    mindmapId: null,
    title: "Untitled Mindmap",
    nodes: [],
    edges: [],
    selectedNodeId: null,
    selectedNodeIds: [],
    revealRequest: null,
    dropTargetId: null,
    selectedEdgeId: null,
    focusedNodeId: null,
    connectFromId: null,
    editingNodeId: null,
    inspectorNodeId: null,
    readOnly: false,
    attachments: [],
    revision: 0,
    dirty: false,
    saveStatus: "idle",
    lastSyncedUpdatedAt: null,
    copiedStyle: null,

    loadMindmap: ({ id, title, nodes, edges, updatedAt, readOnly = false }) => {
      useHistoryStore.getState().reset();
      rawSet({
        mindmapId: id,
        title,
        nodes,
        edges,
        selectedNodeId: null,
        selectedNodeIds: [],
        revealRequest: null,
        dropTargetId: null,
        selectedEdgeId: null,
        focusedNodeId: null,
        connectFromId: null,
        editingNodeId: null,
        inspectorNodeId: null,
        readOnly,
        attachments: [],
        revision: 0,
        dirty: false,
        saveStatus: "idle",
        lastSyncedUpdatedAt: updatedAt,
      });
    },

    onNodesChange: (changes) =>
      set((s) => {
        // React Flow drives selection (click, Cmd-click, Shift-drag marquee) by
        // emitting `select` changes. We keep selection in the store rather than on the
        // node objects (so programmatic actions like addChildNode can select too), so
        // fold these deltas into selectedNodeIds instead of applying them to nodes.
        const selectChanges = changes.filter((c) => c.type === "select");
        const otherChanges = changes.filter((c) => c.type !== "select");

        const meaningful = otherChanges.some(
          (c) =>
            c.type === "position" ||
            c.type === "add" ||
            c.type === "remove" ||
            // A NodeResizer drag: `setAttributes` marks a user-intended resize that
            // writes width/height onto the node, as opposed to the constant
            // measurement-only "dimensions" changes React Flow's ResizeObserver fires
            // (which carry no setAttributes and must NOT dirty the canvas or autosave).
            (c.type === "dimensions" && Boolean(c.setAttributes)),
        );

        const next: Partial<EditorState> = {
          nodes: applyNodeChanges(otherChanges, s.nodes),
          dirty: s.dirty || meaningful,
          revision: meaningful ? s.revision + 1 : s.revision,
        };

        if (selectChanges.length > 0) {
          const selected = new Set(s.selectedNodeIds);
          for (const c of selectChanges) {
            if (c.type !== "select") continue;
            if (c.selected) selected.add(c.id);
            else selected.delete(c.id);
          }
          const ids = [...selected];
          next.selectedNodeIds = ids;
          next.selectedNodeId = ids.length > 0 ? ids[ids.length - 1] : null;
          if (ids.length > 0) next.selectedEdgeId = null;
        }

        return next;
      }),

    onEdgesChange: (changes) =>
      set((s) => ({ edges: applyEdgeChanges(changes, s.edges) })),

    // Called from onNodeDragStart — one history entry per whole drag gesture, not one
    // per position-change event fired while the mouse moves.
    commitBeforeDrag: () => {
      const state = get();
      commitHistory(state.nodes, state.edges);
    },

    setResizedFontSize: (id, fontSize) => {
      const state = get();
      if (state.readOnly) return;
      const target = state.nodes.find((n) => n.id === id);
      const next = clampFontSize(fontSize);
      if (!target || isLocked(target) || target.data.fontSize === next) return;
      set((s) => ({
        nodes: s.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, fontSize: next } } : n)),
        dirty: true,
        revision: s.revision + 1,
      }));
    },

    fitNodeToText: (id) => {
      const state = get();
      if (state.readOnly) return false;
      const target = state.nodes.find((n) => n.id === id);
      if (!target || isLocked(target) || !canFitToText(target)) return false;
      commitHistory(state.nodes, state.edges);
      set((s) => ({
        nodes: s.nodes.map((n) => {
          if (n.id !== id) return n;
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          const { width, height, ...rest } = n;
          return rest;
        }),
        dirty: true,
        revision: s.revision + 1,
      }));
      return true;
    },

    // Each of these always clears the other, including on deselect (id === null) —
    // clicking empty canvas should drop both a node and an edge selection alike.
    // selectNode collapses the whole multi-selection down to this one node (or none).
    selectNode: (id) =>
      set({ selectedNodeId: id, selectedNodeIds: id ? [id] : [], selectedEdgeId: null }),
    setSelectedNodeIds: (ids) =>
      set({
        selectedNodeIds: ids,
        // Primary = the last one selected; drives the single-node toolbar actions.
        selectedNodeId: ids.length > 0 ? ids[ids.length - 1] : null,
        selectedEdgeId: ids.length > 0 ? null : get().selectedEdgeId,
      }),
    selectEdge: (id) => set({ selectedEdgeId: id, selectedNodeId: null, selectedNodeIds: [] }),
    // Not readOnly-guarded — a view-only visitor can still focus a branch to explore a
    // large shared map, the same way toggleCollapsed and the inspector are allowed.
    setFocusedNode: (id) => set({ focusedNodeId: id }),

    startConnecting: (fromId) => {
      const state = get();
      // A frame (3-3) has no lines.
      if (state.readOnly || !state.nodes.some((n) => n.id === fromId && !isFrame(n))) return false;
      set({ connectFromId: fromId });
      return true;
    },

    cancelConnecting: () => {
      if (get().connectFromId) set({ connectFromId: null });
    },

    connectTo: (targetId) => {
      const state = get();
      const from = state.connectFromId;
      if (!from) return {};
      if (state.readOnly || !state.nodes.some((n) => n.id === from)) {
        set({ connectFromId: null });
        return {};
      }
      const blocked = connectionBlocker(state.edges, from, targetId);
      if (blocked === "same") set({ connectFromId: null });
      if (blocked) return { blocked };
      const edgeId = get().addLinkEdge(from, targetId);
      if (!edgeId) return {};
      set({ connectFromId: null });
      get().selectEdge(edgeId);
      return { edgeId };
    },

    revealNode: (id) => {
      const state = get();
      if (!state.nodes.some((n) => n.id === id)) return false;
      const ancestors = new Set<string>();
      for (let p = getParentId(state.edges, id); p && !ancestors.has(p); p = getParentId(state.edges, p)) {
        ancestors.add(p);
      }
      const opens = state.nodes.some((n) => ancestors.has(n.id) && n.data.collapsed);
      const focused = getFocusedSubtree(state.edges, state.focusedNodeId);
      set((s) => ({
        ...(opens
          ? {
              nodes: s.nodes.map((n) =>
                ancestors.has(n.id) && n.data.collapsed ? { ...n, data: { ...n.data, collapsed: false } } : n,
              ),
              dirty: true,
              revision: s.revision + 1,
            }
          : {}),
        ...(focused && !focused.has(id) ? { focusedNodeId: null } : {}),
        selectedNodeId: id,
        selectedNodeIds: [id],
        selectedEdgeId: null,
        revealRequest: { ids: [id], seq: (s.revealRequest?.seq ?? 0) + 1 },
      }));
      return true;
    },

    connectAt: (position) => {
      const state = get();
      const from = state.connectFromId;
      if (!from) return null;
      set({ connectFromId: null });
      if (state.readOnly) return null;
      return get().addLinkedNode(from, position);
    },
    setEditingNode: (id) => {
      if (get().readOnly) return;
      set({ editingNodeId: id });
    },
    // Not readOnly-guarded — a VIEW-only visitor can still open a node's inspector to
    // read its note/attachments, the same way toggleCollapsed is allowed for them too.
    setInspectorNode: (id) => set({ inspectorNodeId: id }),

    setTitle: (title, options) => {
      const state = get();
      if (state.readOnly || title === state.title) return;
      if (options?.undoable !== false) commitHistory(state.nodes, state.edges);
      set((s) => ({ title, dirty: true, revision: s.revision + 1 }));
    },

    updateNodeLabel: (id, label) => {
      const state = get();
      if (state.readOnly) return;
      const target = state.nodes.find((n) => n.id === id);
      if (!target || target.data.label === label) return;

      commitHistory(state.nodes, state.edges);
      set((s) => ({
        nodes: s.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, label } } : n)),
        dirty: true,
        revision: s.revision + 1,
      }));
    },

    relabelNodes: (labels) => {
      const state = get();
      if (state.readOnly) return 0;
      const changing = state.nodes.filter((n) => n.id in labels && n.data.label !== labels[n.id]);
      if (changing.length === 0) return 0;

      commitHistory(state.nodes, state.edges);
      set((s) => ({
        nodes: s.nodes.map((n) =>
          n.id in labels && n.data.label !== labels[n.id] ? { ...n, data: { ...n.data, label: labels[n.id] } } : n,
        ),
        dirty: true,
        revision: s.revision + 1,
      }));
      return changing.length;
    },

    updateNodeColor: (id, color) => get().updateNodeStyle(id, { color }),

    updateNodeShape: (id, shape) => get().updateNodeStyle(id, { shape }),

    updateNodeSize: (id, size) => get().updateNodeStyle(id, { size }),

    updateNodeFontSize: (id, fontSize) => get().updateNodeStyle(id, { fontSize }),

    updateNodeIcon: (id, icon) => get().updateNodeStyle(id, { icon }),

    updateNodeStyle: (id, patch) => {
      const state = get();
      if (state.readOnly) return;
      const target = state.nodes.find((n) => n.id === id);
      if (!target) return;
      const changes = STYLE_KEYS.filter((k) => k in patch && patch[k] !== target.data[k]);
      if (changes.length === 0) return;

      commitHistory(state.nodes, state.edges);
      const next = Object.fromEntries(changes.map((k) => [k, patch[k]]));
      set((s) => ({
        nodes: s.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...next } } : n)),
        dirty: true,
        revision: s.revision + 1,
      }));
    },

    copyStyle: () => {
      const { nodes, edges, selectedNodeId } = get();
      if (!selectedNodeId || getHiddenIds(nodes, edges).has(selectedNodeId)) return false;
      const node = nodes.find((n) => n.id === selectedNodeId);
      if (!node) return false;
      set({ copiedStyle: styleOf(node.data) });
      return true;
    },

    pasteStyle: () => {
      const state = get();
      const copied = state.copiedStyle;
      if (state.readOnly || !copied) return 0;
      const hidden = getHiddenIds(state.nodes, state.edges);
      const targets = new Set(state.selectedNodeIds.filter((id) => !hidden.has(id)));
      const changed = new Map<string, MindmapNodeData>();
      for (const n of state.nodes) {
        if (!targets.has(n.id)) continue;
        const data = withStyle(n.data, pastePatch(copied, n.data));
        if (data !== n.data) changed.set(n.id, data);
      }
      if (changed.size === 0) return 0;

      commitHistory(state.nodes, state.edges);
      set((s) => ({
        nodes: s.nodes.map((n) => {
          const data = changed.get(n.id);
          return data ? { ...n, data } : n;
        }),
        dirty: true,
        revision: s.revision + 1,
      }));
      return changed.size;
    },

    updateNodeNote: (id, note) => {
      const state = get();
      if (state.readOnly) return;
      const target = state.nodes.find((n) => n.id === id);
      if (!target || target.data.note === note) return;

      commitHistory(state.nodes, state.edges);
      set((s) => ({
        nodes: s.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, note } } : n)),
        dirty: true,
        revision: s.revision + 1,
      }));
    },

    updateNodeTask: (id, task) => {
      const state = get();
      if (state.readOnly) return;
      const target = state.nodes.find((n) => n.id === id);
      if (!target) return;
      // Re-picking the same status/date is not an edit: no undo step, no save.
      if (stableStringify(target.data.task ?? null) === stableStringify(task ?? null)) return;

      commitHistory(state.nodes, state.edges);
      set((s) => ({
        nodes: s.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, task } } : n)),
        dirty: true,
        revision: s.revision + 1,
      }));
    },

    // Not committed to undo history — collapsing/expanding is a view convenience, not
    // a content edit, and undo-ing it when the user expected their last edit to revert
    // would be surprising. Deliberately allowed even when readOnly: a view-only shared
    // visitor can still collapse branches to explore a large mindmap locally — it's
    // harmless since no autosave subscriber exists in that mode to persist it.
    toggleCollapsed: (id) =>
      set((s) => ({
        nodes: s.nodes.map((n) =>
          n.id === id ? { ...n, data: { ...n.data, collapsed: !n.data.collapsed } } : n,
        ),
        dirty: true,
        revision: s.revision + 1,
      })),

    // Not an undo step, like a single toggle (Undo keeps the current collapse state,
    // see keepCurrentCollapse) — Expand/Collapse all offer their own Undo instead.
    // Allowed on a view-only map, locally, like toggleCollapsed.
    setCollapsed: (ids, collapsed) => {
      const state = get();
      const want = new Set(ids);
      const changing = state.nodes.filter((n) => want.has(n.id) && Boolean(n.data.collapsed) !== collapsed);
      if (changing.length === 0) return 0;
      const change = new Set(changing.map((n) => n.id));
      const nodes = state.nodes.map((n) => (change.has(n.id) ? { ...n, data: { ...n.data, collapsed } } : n));
      // Ideas now inside a closed branch can't stay selected (nothing would show them).
      const hidden = collapsed ? getHiddenIds(nodes, state.edges) : new Set<string>();
      const selectedNodeIds = state.selectedNodeIds.filter((id) => !hidden.has(id));
      set((s) => ({
        nodes,
        dirty: true,
        revision: s.revision + 1,
        ...(selectedNodeIds.length !== state.selectedNodeIds.length
          ? { selectedNodeIds, selectedNodeId: selectedNodeIds.at(-1) ?? null }
          : {}),
      }));
      return change.size;
    },

    addChildNode: (parentId, at, forcedSide) => {
      const state = get();
      if (state.readOnly) return null;
      const parent = state.nodes.find((n) => n.id === parentId);
      // A frame (3-3) never has a branch.
      if (!parent || isFrame(parent)) return null;

      commitHistory(state.nodes, state.edges);

      // Priority: an explicit drop point (drag-to-empty-canvas) infers its own side
      // from where it actually landed — it should never fight the position the user
      // just chose. Then an explicit forced side (the directional arrow buttons) —
      // "add to the left" always means left. Otherwise the usual auto-placement: a
      // root's direct children alternate left/right; a deeper node's children all
      // continue the same direction its own branch already established.
      const side: BranchSide = at
        ? sideOf({ position: at }, parent)
        : (forcedSide ?? pickChildSide(state.nodes, state.edges, parentId));
      const siblingsOnSameSide = countChildrenOnSide(state.nodes, state.edges, parentId, side);
      // Inside a vertical branch (3-4) a new child goes on growing up or down — next in
      // the row past its parent's other children; a "+" beside it still goes beside.
      const vertical = getVerticalBranches(state.nodes, state.edges).get(parentId);
      const id = generateNodeId();
      const newNode: MindmapNode = {
        id,
        type: "mindmapNode",
        position: { x: 0, y: 0 },
        data: {
          label: "",
          color: resolveNewNodeColor(state.nodes, state.edges, parentId),
        },
      };
      newNode.position =
        at ??
        (vertical && !forcedSide
          ? nextChildSlot([...state.nodes, newNode], state.edges, parentId, id, side, vertical)
          : forcedSide && !vertical && facesOwnParent(state.nodes, state.edges, parent, forcedSide)
            ? positionBelow(state.nodes, state.edges, parent)
            : computeChildPosition(parent, side, siblingsOnSameSide));
      const newEdge: MindmapEdge = {
        id: generateEdgeId(parentId, id),
        type: "mindmapEdge",
        source: parentId,
        target: id,
      };

      set((s) => ({
        nodes: [...s.nodes, newNode],
        edges: [...s.edges, newEdge],
        selectedNodeId: id,
        selectedNodeIds: [id],
        editingNodeId: id,
        dirty: true,
        revision: s.revision + 1,
      }));

      return id;
    },

    addSiblingNode: (nodeId) => {
      const state = get();
      // Enter on a frame renames it instead (the keyboard falls back to editing).
      if (isFrame(state.nodes.find((n) => n.id === nodeId))) return null;
      const parentId = getParentId(state.edges, nodeId);
      if (!parentId) return get().addRootNode(undefined, { afterId: nodeId });
      if (!state.nodes.some((n) => n.id === nodeId)) return get().addChildNode(parentId);
      // Directly beneath the node the user actually selected — same side, same column,
      // height-aware gap — spliced right after it in the sibling order, with the
      // siblings below moved down just enough to fit.
      return get().insertSibling(nodeId, "after");
    },

    insertSibling: (refId, where) => {
      const state = get();
      if (state.readOnly || isFrame(state.nodes.find((n) => n.id === refId))) return null;
      const plan = planSiblingInsert(state.nodes, state.edges, refId, where);
      if (!plan) return null;
      commitHistory(state.nodes, state.edges);
      set((s) => ({
        nodes: plan.nodes,
        edges: plan.edges,
        selectedNodeId: plan.id,
        selectedNodeIds: [plan.id],
        editingNodeId: plan.id,
        dirty: true,
        revision: s.revision + 1,
      }));
      return plan.id;
    },

    addRootNode: (at, options) => {
      const state = get();
      if (state.readOnly) return null;

      commitHistory(state.nodes, state.edges);

      // Preferred: center the new idea on where the user is pointing (an explicit
      // point from a pane double-click, else the cursor's last tracked canvas
      // position). Fallback: below-and-left of everything else, so it still reads as
      // a fresh start rather than overlapping any existing tree's bounding box.
      const cursor = at ?? getLastCanvasPoint();
      const minX = state.nodes.length > 0 ? Math.min(...state.nodes.map((n) => n.position.x)) : 0;
      const maxY = state.nodes.length > 0 ? Math.max(...state.nodes.map((n) => n.position.y)) : 0;
      const position = cursor
        ? { x: cursor.x - ROOT_AT_CURSOR_OFFSET.x, y: cursor.y - ROOT_AT_CURSOR_OFFSET.y }
        : { x: minX, y: maxY + 160 };

      const id = generateNodeId();
      const newNode: MindmapNode = {
        id,
        type: "mindmapNode",
        position,
        data: { label: "", color: resolveNewRootColor(state.nodes, state.edges) },
      };

      const afterIndex = options?.afterId ? state.nodes.findIndex((n) => n.id === options.afterId) : -1;
      set((s) => ({
        nodes:
          afterIndex >= 0
            ? [...s.nodes.slice(0, afterIndex + 1), newNode, ...s.nodes.slice(afterIndex + 1)]
            : [...s.nodes, newNode],
        selectedNodeId: id,
        selectedNodeIds: [id],
        editingNodeId: id,
        dirty: true,
        revision: s.revision + 1,
      }));

      return id;
    },

    connectSelectedNodes: () => {
      const state = get();
      if (state.readOnly) return 0;
      // Frames (3-3) have no lines: the ideas chosen with them are still joined.
      const present = new Set(state.nodes.filter((n) => !isFrame(n)).map((n) => n.id));
      const pairs = planSelectedConnections(
        state.edges,
        state.selectedNodeIds.filter((id) => present.has(id)),
        state.selectedNodeId,
      );
      if (pairs.length === 0) return 0;

      commitHistory(state.nodes, state.edges);
      const newEdges: MindmapEdge[] = pairs.map(([source, target]) => ({
        id: generateEdgeId(source, target),
        type: "mindmapEdge",
        source,
        target,
        data: { kind: "link" },
      }));
      set((s) => ({
        edges: [...s.edges, ...newEdges],
        dirty: true,
        revision: s.revision + 1,
      }));
      return newEdges.length;
    },

    addLinkedNode: (fromNodeId, position) => {
      const state = get();
      if (state.readOnly) return null;
      const fromNode = state.nodes.find((n) => n.id === fromNodeId);
      if (!fromNode || isFrame(fromNode)) return null;

      commitHistory(state.nodes, state.edges);

      const id = generateNodeId();
      const newNode: MindmapNode = {
        id,
        type: "mindmapNode",
        position,
        // resolveNewRootColor (an independent idea's own color), not
        // resolveNewNodeColor (which picks from the parent's own family) — this
        // node isn't a hierarchy child, so it shouldn't visually read as one.
        data: { label: "", color: resolveNewRootColor(state.nodes, state.edges) },
      };
      const newEdge: MindmapEdge = {
        id: generateEdgeId(fromNodeId, id),
        type: "mindmapEdge",
        source: fromNodeId,
        target: id,
        data: { kind: "link" },
      };

      set((s) => ({
        nodes: [...s.nodes, newNode],
        edges: [...s.edges, newEdge],
        selectedNodeId: id,
        selectedNodeIds: [id],
        editingNodeId: id,
        dirty: true,
        revision: s.revision + 1,
      }));

      return id;
    },

    addDirectionalNode: (nodeId, direction, options) => {
      const state = get();
      if (state.readOnly) return null;
      const node = state.nodes.find((n) => n.id === nodeId);
      if (!node || isFrame(node)) return null;

      if (direction === "left" || direction === "right") {
        // Reuses addChildNode's own side-aware placement/stacking, just forcing the
        // side instead of letting it infer one — "add to the left" should always
        // mean left, overriding whatever the auto-alternation would have picked.
        return get().addChildNode(nodeId, undefined, direction);
      }

      // Idea cards: up/down are structure. On a branch node, a sibling right above /
      // below it. On a main idea reading left-right, a vertical branch growing that
      // way (3-4); with inStack (⇧⌘↑/↓), or in a top-to-bottom or radial tree, a first /
      // last child in its list.
      if (isIdeaCard(node)) {
        const where = direction === "up" ? "before" : "after";
        if (getParentId(state.edges, nodeId)) return get().insertSibling(nodeId, where);
        const grows = !options?.inStack && getTreeLayoutModes(state.nodes, state.edges).get(nodeId) === "LR";
        const plan = grows
          ? planVerticalBranch(state.nodes, state.edges, nodeId, direction)
          : planRootEndChild(state.nodes, state.edges, nodeId, direction === "up" ? "first" : "last");
        if (!plan) return null;
        commitHistory(state.nodes, state.edges);
        set((s) => ({
          nodes: plan.nodes,
          edges: plan.edges,
          selectedNodeId: plan.id,
          selectedNodeIds: [plan.id],
          editingNodeId: plan.id,
          dirty: true,
          revision: s.revision + 1,
        }));
        return plan.id;
      }

      // Other kinds, up/down: a linked note in that direction (a link edge, not a
      // hierarchy child) — unchanged from before up/down became structural on cards.
      const GAP = 180;
      const STACK = 70;
      const existingInDirection = state.edges.filter((e) => {
        const otherId = e.source === nodeId ? e.target : e.target === nodeId ? e.source : null;
        const other = otherId ? state.nodes.find((n) => n.id === otherId) : undefined;
        if (!other) return false;
        return direction === "down" ? other.position.y > node.position.y : other.position.y < node.position.y;
      }).length;

      const position = {
        x: node.position.x + existingInDirection * STACK,
        y: node.position.y + (direction === "down" ? GAP : -GAP),
      };
      return get().addLinkedNode(nodeId, position);
    },

    addFileNode: (label, isImage, at) => {
      const state = get();
      if (state.readOnly) return null;

      commitHistory(state.nodes, state.edges);

      const id = generateNodeId();
      // Centred where the user is pointing (or dropped it / the middle of the view),
      // using the size a picture or file chip has before it loads — not an idea
      // card's offset, which left a picture hanging off to the lower right. Else
      // below everything.
      const kind = isImage ? { imageOnly: true } : { fileOnly: true };
      const size = getNodeSize({ id, type: "mindmapNode", position: { x: 0, y: 0 }, data: { label, ...kind } });
      const position = standalonePosition(state.nodes, at, size.width, size.height);

      const newNode: MindmapNode = {
        id,
        type: "mindmapNode",
        position,
        // imageOnly/fileOnly both hide all card chrome; the label (filename) is
        // kept for the outline view/exports. No color dot is shown, but a color is
        // still assigned so a link edge drawn FROM this node has a sensible stroke
        // color.
        data: {
          label,
          ...(isImage ? { imageOnly: true } : { fileOnly: true }),
          color: resolveNewRootColor(state.nodes, state.edges),
        },
      };

      // Not selected-into-edit like a text idea (there's no label to type) — just
      // selected, so the size/delete toolbar actions apply to it immediately.
      set((s) => ({
        nodes: [...s.nodes, newNode],
        selectedNodeId: id,
        selectedNodeIds: [id],
        dirty: true,
        revision: s.revision + 1,
      }));

      return id;
    },

    addTextNode: (at) => {
      const state = get();
      if (state.readOnly) return null;

      commitHistory(state.nodes, state.edges);

      // Same cursor-preferred placement as addRootNode/addFileNode.
      const cursor = at ?? getLastCanvasPoint();
      const minX = state.nodes.length > 0 ? Math.min(...state.nodes.map((n) => n.position.x)) : 0;
      const maxY = state.nodes.length > 0 ? Math.max(...state.nodes.map((n) => n.position.y)) : 0;
      const position = cursor
        ? { x: cursor.x - ROOT_AT_CURSOR_OFFSET.x, y: cursor.y - ROOT_AT_CURSOR_OFFSET.y }
        : { x: minX, y: maxY + 160 };

      const id = generateNodeId();
      const newNode: MindmapNode = {
        id,
        type: "mindmapNode",
        position,
        // textOnly hides all card chrome — a color is still assigned so a link
        // edge drawn from this node has a sensible stroke color (same reasoning as
        // addFileNode), even though the text itself renders in the default color.
        data: { label: "", textOnly: true, color: resolveNewRootColor(state.nodes, state.edges) },
      };

      // Unlike addFileNode, this selects straight into edit mode — there's real
      // text to type immediately, same as addRootNode/addLinkedNode.
      set((s) => ({
        nodes: [...s.nodes, newNode],
        selectedNodeId: id,
        selectedNodeIds: [id],
        editingNodeId: id,
        dirty: true,
        revision: s.revision + 1,
      }));

      return id;
    },

    addStickyNote: (at) => {
      const state = get();
      if (state.readOnly) return null;

      commitHistory(state.nodes, state.edges);

      // Centred on the point: a note is a 180px square, not a one-line card.
      const position = standalonePosition(state.nodes, at, NOTE_DEFAULT_SIZE, NOTE_DEFAULT_SIZE);

      const id = generateNodeId();
      const newNode: MindmapNode = {
        id,
        type: "mindmapNode",
        position,
        // A square of note paper: an explicit size, so its text fits itself to the
        // note (stickyFontSize) and it can be resized like any other box.
        width: NOTE_DEFAULT_SIZE,
        height: NOTE_DEFAULT_SIZE,
        // sticky renders as a solid block of this color — unlike other node kinds,
        // the color here isn't just an accent, it's the whole visible fill.
        data: { label: "", sticky: true, color: NOTE_DEFAULT_COLOR },
      };

      // Selects straight into edit mode, same as addTextNode.
      set((s) => ({
        nodes: [...s.nodes, newNode],
        selectedNodeId: id,
        selectedNodeIds: [id],
        editingNodeId: id,
        dirty: true,
        revision: s.revision + 1,
      }));

      return id;
    },

    addShapeNode: (shape, at) => {
      const state = get();
      if (state.readOnly) return null;

      commitHistory(state.nodes, state.edges);

      // Drawn shapes have a fixed default box (see SHAPE_DEFAULT_WIDTH); plain
      // cards size to their text, so centre on a typical new card instead.
      const drawn = POLYGON_SHAPES.has(shape);
      const w = drawn ? SHAPE_DEFAULT_WIDTH.medium : NEW_CARD_WIDTH;
      const h = drawn ? w * (SHAPE_ASPECT[shape] ?? 1) : NEW_CARD_HEIGHT;

      const id = generateNodeId();
      const newNode: MindmapNode = {
        id,
        type: "mindmapNode",
        position: standalonePosition(state.nodes, at, w, h),
        data: {
          label: "",
          color: resolveNewRootColor(state.nodes, state.edges),
          // "rounded" is stored as absent, same as the Change shape picker does.
          ...(shape !== "rounded" ? { shape } : {}),
        },
      };

      set((s) => ({
        nodes: [...s.nodes, newNode],
        selectedNodeId: id,
        selectedNodeIds: [id],
        editingNodeId: id,
        dirty: true,
        revision: s.revision + 1,
      }));

      return id;
    },

    addFrame: (at) => {
      const state = get();
      if (state.readOnly) return null;
      const hidden = getHiddenIds(state.nodes, state.edges);
      const chosen = new Set(state.selectedNodeIds);
      const around = state.nodes.filter((n) => chosen.has(n.id) && !hidden.has(n.id));
      const box =
        around.length > 0
          ? frameAround(boundsOf(around))
          : {
              ...standalonePosition(state.nodes, at, FRAME_DEFAULT_SIZE.width, FRAME_DEFAULT_SIZE.height),
              ...FRAME_DEFAULT_SIZE,
            };

      commitHistory(state.nodes, state.edges);
      const id = generateNodeId();
      const frame: MindmapNode = {
        id,
        type: "mindmapNode",
        position: { x: box.x, y: box.y },
        // Within what a map may hold (10,000 each way).
        width: Math.min(FRAME_MAX_SIDE, Math.round(box.width)),
        height: Math.min(FRAME_MAX_SIDE, Math.round(box.height)),
        data: { label: "", frame: true },
      };
      // First in the map: an older build, which draws in map order, puts it under the
      // ideas instead of over them (this one draws frames under everything anyway).
      set((s) => ({
        nodes: [frame, ...s.nodes],
        selectedNodeId: id,
        selectedNodeIds: [id],
        editingNodeId: id,
        dirty: true,
        revision: s.revision + 1,
      }));
      return id;
    },

    addLinkEdge: (source, target, sourceHandle, targetHandle) => {
      const state = get();
      if (state.readOnly) return null;
      // Both ends must be ideas: a frame (3-3) has no lines.
      const ends = [source, target].map((id) => state.nodes.find((n) => n.id === id));
      if (ends.some((n) => !n || isFrame(n))) return null;
      // One connection per unordered pair, regardless of kind — a second link between
      // nodes already connected (by hierarchy or an earlier link) would just overlap
      // the existing line with nothing new to show.
      if (connectionBlocker(state.edges, source, target)) return null;

      commitHistory(state.nodes, state.edges);

      const id = generateEdgeId(source, target);
      const newEdge: MindmapEdge = {
        id,
        type: "mindmapEdge",
        source,
        target,
        sourceHandle,
        targetHandle,
        data: { kind: "link" },
      };

      set((s) => ({
        edges: [...s.edges, newEdge],
        dirty: true,
        revision: s.revision + 1,
      }));

      return id;
    },

    removeLinkEdge: (edgeId) => {
      const state = get();
      if (state.readOnly) return;
      // Guard against ever deleting a hierarchy edge through this path — it only ever
      // gets called from the link edge's own delete button, but stays defensive.
      const target = state.edges.find((e) => e.id === edgeId);
      if (!target || isHierarchyEdge(target)) return;

      commitHistory(state.nodes, state.edges);
      set((s) => ({
        edges: s.edges.filter((e) => e.id !== edgeId),
        selectedEdgeId: s.selectedEdgeId === edgeId ? null : s.selectedEdgeId,
        dirty: true,
        revision: s.revision + 1,
      }));
    },

    updateLinkEdge: (edgeId, patch) => {
      const state = get();
      if (state.readOnly) return false;
      const edge = state.edges.find((e) => e.id === edgeId);
      if (!edge || isHierarchyEdge(edge)) return false;
      const data: Record<string, unknown> = { ...edge.data };
      for (const key of LINK_LOOK_KEYS) {
        if (!(key in patch)) continue;
        const raw = patch[key];
        const value = key === "label" && typeof raw === "string" ? clampEdgeLabel(raw) : raw;
        if (value === undefined || value === "") delete data[key];
        else data[key] = value;
      }
      if (stableStringify(data) === stableStringify(edge.data ?? {})) return false;

      commitHistory(state.nodes, state.edges);
      set((s) => ({
        edges: s.edges.map((e) => (e.id === edgeId ? { ...e, data: data as MindmapEdgeData } : e)),
        dirty: true,
        revision: s.revision + 1,
      }));
      return true;
    },

    reconnectLinkEdge: (edgeId, newSource, newTarget) => {
      const state = get();
      if (state.readOnly) return;
      if (newSource === newTarget) return;
      if ([newSource, newTarget].some((id) => isFrame(state.nodes.find((n) => n.id === id)))) return;

      const target = state.edges.find((e) => e.id === edgeId);
      // Same defensive guard as removeLinkEdge — reconnecting is only ever wired up
      // for link edges; hierarchy shape only ever changes through the structural
      // actions (addChildNode, deleteNodeAndSubtree, etc).
      if (!target || isHierarchyEdge(target)) return;
      if (!state.nodes.some((n) => n.id === newSource) || !state.nodes.some((n) => n.id === newTarget)) {
        return;
      }

      // Dragging this edge's end onto a pair that's already connected some other way
      // would just overlap an existing line — reject rather than create a duplicate.
      const wouldDuplicate = state.edges.some(
        (e) =>
          e.id !== edgeId &&
          ((e.source === newSource && e.target === newTarget) ||
            (e.source === newTarget && e.target === newSource)),
      );
      if (wouldDuplicate) return;

      commitHistory(state.nodes, state.edges);
      // Regenerate the id from the new endpoints rather than keeping the old one —
      // ids are otherwise always derived from (source, target) (see addLinkEdge), so
      // a reconnected edge keeping its pre-reconnect id could collide with a later,
      // unrelated edge freshly created between that original pair: both edges would
      // then share one id, and selecting either one would satisfy `isSelected` for
      // both (the exact cause of two link-delete buttons appearing at once). The
      // wouldDuplicate check above already guarantees no other edge currently
      // occupies (newSource, newTarget) in this order, so the new id is safe.
      const newId = generateEdgeId(newSource, newTarget);
      set((s) => ({
        edges: s.edges.map((e) =>
          e.id === edgeId ? { ...e, id: newId, source: newSource, target: newTarget } : e,
        ),
        selectedEdgeId: s.selectedEdgeId === edgeId ? newId : s.selectedEdgeId,
        dirty: true,
        revision: s.revision + 1,
      }));
    },

    deleteNodeAndSubtree: (nodeId) => {
      const state = get();
      if (state.readOnly) return NOTHING_DELETED;
      // A locked idea stays — chosen, with its branch; inside this branch, on its own.
      const { remove: idsToRemove, removed, kept } = planRemoval(state.nodes, state.edges, [nodeId], true);
      if (idsToRemove.size === 0) return { removed: 0, kept };

      commitHistory(state.nodes, state.edges);

      const survivingEdgeIds = new Set(
        state.edges
          .filter((e) => !idsToRemove.has(e.source) && !idsToRemove.has(e.target))
          .map((e) => e.id),
      );
      set((s) => {
        const remainingSelected = s.selectedNodeIds.filter((id) => !idsToRemove.has(id));
        return {
          nodes: s.nodes.filter((n) => !idsToRemove.has(n.id)),
          edges: s.edges.filter((e) => !idsToRemove.has(e.source) && !idsToRemove.has(e.target)),
          selectedNodeIds: remainingSelected,
          selectedNodeId: remainingSelected.length > 0 ? remainingSelected[remainingSelected.length - 1] : null,
          selectedEdgeId: s.selectedEdgeId && !survivingEdgeIds.has(s.selectedEdgeId) ? null : s.selectedEdgeId,
          editingNodeId: s.editingNodeId && idsToRemove.has(s.editingNodeId) ? null : s.editingNodeId,
          inspectorNodeId:
            s.inspectorNodeId && idsToRemove.has(s.inspectorNodeId) ? null : s.inspectorNodeId,
          focusedNodeId: s.focusedNodeId && idsToRemove.has(s.focusedNodeId) ? null : s.focusedNodeId,
          dirty: true,
          revision: s.revision + 1,
        };
      });
      return { removed: removed.length, kept };
    },

    deleteNodesOnly: (nodeIds) => {
      const state = get();
      if (state.readOnly) return NOTHING_DELETED;
      // Locked ideas stay (3-1).
      const { remove: ids, kept } = planRemoval(state.nodes, state.edges, nodeIds, false);
      if (ids.size === 0) return { removed: 0, kept };
      commitHistory(state.nodes, state.edges);

      // One at a time, so a deleted idea's children climb past a deleted parent too.
      // (Their files stay in memory, like any delete: Undo brings the images back.)
      let edges = state.edges;
      for (const id of ids) edges = promoteChildrenEdges(edges, id);
      const gone = (id: string | null) => id !== null && ids.has(id);
      set((s) => {
        const remainingSelected = s.selectedNodeIds.filter((id) => !ids.has(id));
        return {
          nodes: s.nodes.filter((n) => !ids.has(n.id)),
          edges,
          selectedNodeIds: remainingSelected,
          selectedNodeId: remainingSelected.length > 0 ? remainingSelected[remainingSelected.length - 1] : null,
          selectedEdgeId: s.selectedEdgeId && edges.some((e) => e.id === s.selectedEdgeId) ? s.selectedEdgeId : null,
          editingNodeId: gone(s.editingNodeId) ? null : s.editingNodeId,
          inspectorNodeId: gone(s.inspectorNodeId) ? null : s.inspectorNodeId,
          focusedNodeId: gone(s.focusedNodeId) ? null : s.focusedNodeId,
          dirty: true,
          revision: s.revision + 1,
        };
      });
      return { removed: ids.size, kept };
    },

    reparentNode: (id, newParentId, options) => {
      const state = get();
      if (state.readOnly) return false;
      const node = state.nodes.find((n) => n.id === id);
      if (!node || (newParentId && !state.nodes.some((n) => n.id === newParentId))) return false;
      // A frame (3-3) is never in the tree, as a child or a parent.
      if (isFrame(node) || isFrame(state.nodes.find((n) => n.id === newParentId))) return false;
      if (!canReparent(state.edges, id, newParentId)) return false;
      if (!options?.withinDrag) commitHistory(state.nodes, state.edges);

      const edges = reparentEdges(state.edges, id, newParentId);
      // Up or down (3-4) was about where it hung; under its new parent it's a side
      // branch (or follows that parent's row).
      let nodes = state.nodes.map((n) => (n.id === id && n.data.branch ? { ...n, data: withoutBranch(n.data) } : n));
      if (newParentId) {
        const flow = childFlow(state.nodes, state.edges, newParentId);
        const side = pickChildSide(state.nodes, state.edges, newParentId);
        const slot = nextChildSlot(nodes, edges, newParentId, id, side, flow);
        const dx = slot.x - node.position.x;
        const dy = slot.y - node.position.y;
        const moving = new Set(getSubtreeIds(edges, id));
        nodes = nodes.map((n) =>
          moving.has(n.id) ? { ...n, position: { x: n.position.x + dx, y: n.position.y + dy } } : n,
        );
      }
      set((s) => ({
        nodes,
        edges,
        selectedNodeId: id,
        selectedNodeIds: [id],
        selectedEdgeId: null,
        dropTargetId: null,
        dirty: true,
        revision: s.revision + 1,
      }));
      return true;
    },

    convertLinkToHierarchy: (edgeId, parentId, options) => {
      const state = get();
      if (state.readOnly) return false;
      const option = linkBranchOptions(state.edges, edgeId).find((o) => o.parentId === parentId);
      if (!option || !option.allowed || (option.move && !options?.move)) return false;
      commitHistory(state.nodes, state.edges);
      const edges = reparentEdges(state.edges, option.childId, parentId);
      set((s) => ({
        edges,
        selectedNodeId: option.childId,
        selectedNodeIds: [option.childId],
        selectedEdgeId: null,
        dirty: true,
        revision: s.revision + 1,
      }));
      return true;
    },

    detachFromParent: (id) => get().reparentNode(id, null),

    indentNode: (id) => {
      const state = get();
      if (state.readOnly) return false;
      const newParentId = previousSiblingId(state.nodes, state.edges, id);
      if (!newParentId || !get().reparentNode(id, newParentId)) return false;
      // Show it where it went: a collapsed new parent opens (not an undo step, like
      // any expand/collapse).
      set((s) => ({
        nodes: s.nodes.map((n) =>
          n.id === newParentId && n.data.collapsed ? { ...n, data: { ...n.data, collapsed: false } } : n,
        ),
      }));
      return true;
    },

    outdentNode: (id) => {
      const state = get();
      if (state.readOnly) return false;
      const plan = planOutdent(state.nodes, state.edges, id);
      if (!plan) return false;
      commitHistory(state.nodes, state.edges);
      set((s) => ({
        nodes: plan.nodes,
        edges: plan.edges,
        selectedNodeId: id,
        selectedNodeIds: [id],
        selectedEdgeId: null,
        dirty: true,
        revision: s.revision + 1,
      }));
      return true;
    },

    moveSibling: (id, dir) => {
      const state = get();
      if (state.readOnly) return false;
      const plan = planReorder(state.nodes, state.edges, id, dir);
      if (!plan) return false;
      commitHistory(state.nodes, state.edges);
      set((s) => ({
        nodes: plan.nodes,
        edges: plan.edges,
        selectedNodeId: id,
        selectedNodeIds: [id],
        dirty: true,
        revision: s.revision + 1,
      }));
      return true;
    },

    settleBranches: (startRegions) => {
      const state = get();
      if (state.readOnly) return;
      const changes = settledBranches(state.nodes, state.edges, startRegions);
      if (changes.size === 0) return;
      set((s) => ({
        nodes: s.nodes.map((n) => {
          if (!changes.has(n.id)) return n;
          const branch = changes.get(n.id);
          return { ...n, data: branch ? { ...n.data, branch } : withoutBranch(n.data) };
        }),
        dirty: true,
        revision: s.revision + 1,
      }));
    },

    moveNodesBy: (start, delta) => {
      if (get().readOnly) return;
      set((s) => ({
        nodes: s.nodes.map((n) => {
          const from = start[n.id];
          return from ? { ...n, position: { x: from.x + delta.x, y: from.y + delta.y } } : n;
        }),
        dirty: true,
        revision: s.revision + 1,
      }));
    },

    setDropTarget: (id) => {
      if (get().dropTargetId !== id) set({ dropTargetId: id });
    },

    updateSelectedNodesColor: (color) => {
      const state = get();
      if (state.readOnly) return;
      const targets = new Set(state.selectedNodeIds);
      if (targets.size === 0) return;

      commitHistory(state.nodes, state.edges);
      set((s) => ({
        nodes: s.nodes.map((n) => (targets.has(n.id) ? { ...n, data: { ...n.data, color } } : n)),
        dirty: true,
        revision: s.revision + 1,
      }));
    },

    deleteSelectedNodes: () => {
      const state = get();
      if (state.readOnly || state.selectedNodeIds.length === 0) return NOTHING_DELETED;

      // Union of every selected node's subtree — deleting a parent already removes its
      // children, so overlapping selections collapse to the same removal set cleanly.
      // Locked ideas stay, and stay selected (3-1).
      const { remove: idsToRemove, removed, kept } = planRemoval(state.nodes, state.edges, state.selectedNodeIds, true);
      if (idsToRemove.size === 0) return { removed: 0, kept };

      commitHistory(state.nodes, state.edges);

      const remainingSelected = state.selectedNodeIds.filter((id) => !idsToRemove.has(id));
      set((s) => ({
        nodes: s.nodes.filter((n) => !idsToRemove.has(n.id)),
        edges: s.edges.filter((e) => !idsToRemove.has(e.source) && !idsToRemove.has(e.target)),
        selectedNodeIds: remainingSelected,
        selectedNodeId: remainingSelected.length > 0 ? remainingSelected[remainingSelected.length - 1] : null,
        editingNodeId: s.editingNodeId && idsToRemove.has(s.editingNodeId) ? null : s.editingNodeId,
        inspectorNodeId: s.inspectorNodeId && idsToRemove.has(s.inspectorNodeId) ? null : s.inspectorNodeId,
        focusedNodeId: s.focusedNodeId && idsToRemove.has(s.focusedNodeId) ? null : s.focusedNodeId,
        dirty: true,
        revision: s.revision + 1,
      }));
      return { removed: removed.length, kept };
    },

    duplicateSubtree: (nodeId) => {
      if (!getParentId(get().edges, nodeId)) return null; // a main idea has no parent to sit under
      const result = get().duplicateSelection([nodeId]);
      return result.ok ? (result.topIds[0] ?? null) : null;
    },

    duplicateSelection: (ids) => {
      const state = get();
      if (state.readOnly) return { ok: false, reason: "read-only" };
      const hidden = getHiddenIds(state.nodes, state.edges);
      const chosen = (ids ?? state.selectedNodeIds).filter((id) => !hidden.has(id));
      const payload = buildClipboard(state.nodes, state.edges, state.attachments, chosen, state.mindmapId);
      if (!payload) return { ok: false, reason: "nothing" };
      if (!fitsInMap(state.nodes, state.edges, { nodes: payload.nodes.length, edges: payload.edges.length + payload.nodes.length })) {
        return { ok: false, reason: "too-many" };
      }
      commitHistory(state.nodes, state.edges);

      const inst = instantiate(payload);
      const originalOf = new Map([...inst.idMap].map(([oldId, newId]) => [newId, oldId]));
      // The copies start the size their originals are on screen, so making room for
      // them (and the gap below) uses real sizes, not defaults.
      const measuredOf = new Map(state.nodes.map((n) => [n.id, n.measured]));
      const copies = inst.nodes.map((n) => {
        const m = measuredOf.get(originalOf.get(n.id)!);
        return m ? { ...n, measured: { ...m } } : n;
      });
      let nodes = [...state.nodes, ...copies];
      let edges = [...state.edges, ...inst.edges];
      const freeTops: string[] = [];
      for (const top of inst.topIds) {
        const original = originalOf.get(top)!;
        const parentId = getParentId(state.edges, original);
        if (parentId) ({ nodes, edges } = placeBranchAfter(nodes, edges, top, parentId, original));
        else freeTops.push(top);
      }
      if (freeTops.length > 0) {
        // Main ideas and free items: the copies sit just below the originals, as a group.
        const moving = new Set(freeTops.flatMap((t) => getSubtreeIds(edges, t)));
        const box = boundsOf(nodes.filter((n) => moving.has(n.id)));
        nodes = shiftIds(nodes, moving, 0, box.height + DUPLICATE_GAP);
        // …and are listed right after them (outline / export order).
        for (const top of freeTops) {
          const copy = nodes.find((n) => n.id === top)!;
          nodes = nodes.filter((n) => n.id !== top);
          nodes.splice(nodes.findIndex((n) => n.id === originalOf.get(top)) + 1, 0, copy);
        }
      }
      set((s) => ({
        nodes,
        edges,
        selectedNodeIds: inst.topIds,
        selectedNodeId: inst.topIds[inst.topIds.length - 1] ?? null,
        selectedEdgeId: null,
        revealRequest: { ids: inst.topIds, seq: (s.revealRequest?.seq ?? 0) + 1 },
        dirty: true,
        revision: s.revision + 1,
      }));
      return { ok: true, topIds: inst.topIds, idMap: inst.idMap, parentId: null, files: filesFor(payload, inst.idMap) };
    },

    pasteNodes: (payload, options) => {
      const state = get();
      if (state.readOnly) return { ok: false, reason: "read-only" };
      if (payload.nodes.length === 0) return { ok: false, reason: "nothing" };
      const parentId =
        options?.parentId && state.nodes.some((n) => n.id === options.parentId) ? options.parentId : null;
      const lines = payload.edges.length + (parentId ? payload.nodes.length : 0);
      if (!fitsInMap(state.nodes, state.edges, { nodes: payload.nodes.length, edges: lines })) {
        return { ok: false, reason: "too-many" };
      }
      commitHistory(state.nodes, state.edges);

      const inst = instantiate(payload);
      // What was pasted hangs where it lands: a branch copied from above or below its
      // main idea (3-4) arrives as an ordinary one.
      const tops = new Set(inst.topIds);
      const pasted = inst.nodes.map((n) => (tops.has(n.id) && n.data.branch ? { ...n, data: withoutBranch(n.data) } : n));
      let nodes = [...state.nodes, ...pasted];
      let edges = [...state.edges, ...inst.edges];
      if (parentId) {
        // Each pasted branch becomes the parent's next child, where a new one would go.
        const flow = childFlow(nodes, edges, parentId);
        for (const top of inst.topIds) {
          const side = pickChildSide(nodes, edges, parentId);
          edges = [...edges, { id: generateEdgeId(parentId, top), type: "mindmapEdge", source: parentId, target: top }];
          const slot = nextChildSlot(nodes, edges, parentId, top, side, flow);
          const head = nodes.find((n) => n.id === top)!;
          nodes = shiftIds(nodes, new Set(getSubtreeIds(edges, top)), slot.x - head.position.x, slot.y - head.position.y);
        }
        // Show what was pasted: a collapsed parent opens.
        nodes = nodes.map((n) => (n.id === parentId && n.data.collapsed ? { ...n, data: { ...n.data, collapsed: false } } : n));
      } else {
        const pasted = new Set(inst.idMap.values());
        const box = boundsOf(inst.nodes);
        const anchor = options?.at ?? getLastCanvasPoint();
        let dx = anchor ? anchor.x - (box.x + box.width / 2) : DUPLICATE_GAP;
        let dy = anchor ? anchor.y - (box.y + box.height / 2) : DUPLICATE_GAP;
        // Never exactly on top of what's there: a repeated paste steps down and right.
        const head = inst.nodes.find((n) => n.id === inst.topIds[0]) ?? inst.nodes[0];
        const occupied = (x: number, y: number) =>
          state.nodes.some((n) => Math.abs(n.position.x - x) < 4 && Math.abs(n.position.y - y) < 4);
        for (let i = 0; i < 50 && occupied(head.position.x + dx, head.position.y + dy); i++) {
          dx += PASTE_NUDGE;
          dy += PASTE_NUDGE;
        }
        nodes = shiftIds(nodes, pasted, Math.round(dx), Math.round(dy));
      }
      set((s) => ({
        nodes,
        edges,
        selectedNodeIds: inst.topIds,
        selectedNodeId: inst.topIds[inst.topIds.length - 1] ?? null,
        selectedEdgeId: null,
        editingNodeId: null,
        revealRequest: { ids: inst.topIds, seq: (s.revealRequest?.seq ?? 0) + 1 },
        dirty: true,
        revision: s.revision + 1,
      }));
      return { ok: true, topIds: inst.topIds, idMap: inst.idMap, parentId, files: filesFor(payload, inst.idMap) };
    },

    cutSelected: () => {
      const state = get();
      if (state.readOnly) return null;
      const hidden = getHiddenIds(state.nodes, state.edges);
      const ids = state.selectedNodeIds.filter((id) => !hidden.has(id));
      const payload = buildClipboard(state.nodes, state.edges, state.attachments, ids, state.mindmapId);
      if (!payload) return null;
      get().setSelectedNodeIds(ids);
      get().deleteSelectedNodes();
      return payload;
    },

    selectAll: () => {
      const state = get();
      const hidden = getHiddenIds(state.nodes, state.edges);
      const focused = getFocusedSubtree(state.edges, state.focusedNodeId);
      const ids = state.nodes.filter((n) => !hidden.has(n.id) && (!focused || focused.has(n.id))).map((n) => n.id);
      get().setSelectedNodeIds(ids);
      return ids.length;
    },

    applyLayout: (positions, mode) => {
      const state = get();
      if (state.readOnly) return;
      commitHistory(state.nodes, state.edges);

      const stampRoots = mode
        ? new Set(state.nodes.filter((n) => positions[n.id] && isRootNode(state.edges, n.id)).map((n) => n.id))
        : new Set<string>();
      set((s) => ({
        nodes: s.nodes.map((n) => {
          const moved = positions[n.id] ? { ...n, position: positions[n.id] } : n;
          return stampRoots.has(n.id) && mode ? { ...moved, data: { ...moved.data, layout: mode } } : moved;
        }),
        dirty: true,
        revision: s.revision + 1,
      }));
    },

    alignSelected: (to) => arrangeSelected((nodes, ids) => alignPositions(nodes, ids, to)),
    distributeSelected: (axis) => arrangeSelected((nodes, ids) => distributePositions(nodes, ids, axis)),

    setLocked: (ids, locked) => {
      const state = get();
      if (state.readOnly) return 0;
      const chosen = new Set(ids);
      const changing = state.nodes.filter((n) => chosen.has(n.id) && isLocked(n) !== locked);
      if (changing.length === 0) return 0;
      const changingIds = new Set(changing.map((n) => n.id));

      commitHistory(state.nodes, state.edges);
      set((s) => ({
        nodes: s.nodes.map((n) => {
          if (!changingIds.has(n.id)) return n;
          const data = { ...n.data };
          if (locked) data.locked = true;
          else delete data.locked; // unlocked reads as never locked
          return { ...n, data };
        }),
        dirty: true,
        revision: s.revision + 1,
      }));
      return changing.length;
    },

    bringToFront: (ids) => setLayers(bringToFront(get().nodes, ids)),
    sendToBack: (ids) => setLayers(sendToBack(get().nodes, ids)),

    replaceContent: (nodes, edges, title) => {
      const state = get();
      if (state.readOnly) return;
      commitHistory(state.nodes, state.edges);

      rawSet((s) => ({
        nodes,
        edges,
        title: title || s.title,
        selectedNodeId: null,
        selectedNodeIds: [],
        selectedEdgeId: null,
        editingNodeId: null,
        inspectorNodeId: null,
        focusedNodeId: null,
        connectFromId: null,
        dirty: true,
        revision: s.revision + 1,
      }));
    },

    applyRemoteContent: (nodes, edges) => {
      const state = get();

      // See the interface comment above — every existing undo/redo entry predates
      // this content and isn't safe to restore over it anymore. (A view-only visitor
      // has none, and saves nothing.)
      if (!state.readOnly) useHistoryStore.getState().reset();

      const stillExists = (id: string | null) => id !== null && nodes.some((n) => n.id === id);
      rawSet((s) => {
        const survivingSelected = s.selectedNodeIds.filter((id) => nodes.some((n) => n.id === id));
        return {
          nodes,
          edges,
          // A remote edit may have deleted whatever this tab had selected/open for
          // editing — drop the reference rather than pointing at a node that's gone.
          selectedNodeIds: survivingSelected,
          selectedNodeId: survivingSelected.length > 0 ? survivingSelected[survivingSelected.length - 1] : null,
          selectedEdgeId: s.selectedEdgeId && edges.some((e) => e.id === s.selectedEdgeId) ? s.selectedEdgeId : null,
          editingNodeId: stillExists(s.editingNodeId) ? s.editingNodeId : null,
          inspectorNodeId: stillExists(s.inspectorNodeId) ? s.inspectorNodeId : null,
          focusedNodeId: stillExists(s.focusedNodeId) ? s.focusedNodeId : null,
          ...(s.readOnly ? {} : { dirty: true, revision: s.revision + 1 }),
        };
      });
    },

    applyRemoteTitle: (title) => {
      const state = get();
      if (!title || title === state.title) return;
      if (!state.readOnly) useHistoryStore.getState().reset();
      set((s) => ({ title, ...(s.readOnly ? {} : { dirty: true, revision: s.revision + 1 }) }));
    },

    undo: () => {
      const state = get();
      if (state.readOnly) return;
      const restored = useHistoryStore.getState().undo({ nodes: state.nodes, edges: state.edges, title: state.title });
      if (!restored) return;
      rawSet(applyHistorySnapshot(restored, state));
    },

    redo: () => {
      const state = get();
      if (state.readOnly) return;
      const restored = useHistoryStore.getState().redo({ nodes: state.nodes, edges: state.edges, title: state.title });
      if (!restored) return;
      rawSet(applyHistorySnapshot(restored, state));
    },

    setAttachments: (attachments) => set({ attachments }),
    addAttachment: (attachment) => set((s) => ({ attachments: [...s.attachments, attachment] })),
    removeAttachmentRecord: (attachmentId) =>
      set((s) => ({ attachments: s.attachments.filter((a) => a.id !== attachmentId) })),

    markSaving: () => set({ saveStatus: "saving" }),

    markSaved: (updatedAt, savedRevision) =>
      set((s) => ({
        saveStatus: "saved",
        lastSyncedUpdatedAt: updatedAt,
        // If new edits landed while the request was in flight, stay dirty so the
        // next debounce/fallback cycle picks them up instead of losing them.
        dirty: s.revision !== savedRevision,
      })),

    markSaveError: () => set({ saveStatus: "error" }),
    };
  }),
);
