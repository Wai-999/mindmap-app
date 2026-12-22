import { z } from "zod";

export const taskSchema = z.object({
  done: z.boolean(),
  dueDate: z.string().optional(),
  priority: z.enum(["low", "medium", "high"]).optional(),
});

// Absent/"rounded" is the original mindmap look (rounded rectangle). rectangle/pill/
// diamond cover standard flowchart notation (process/terminator/decision). The rest —
// triangle, pentagon, parallelogram, chevron — are general-purpose shapes for visual
// grouping/annotation (a la Freeform's shape grid) rather than flowchart semantics.
export const nodeShapeSchema = z.enum([
  "rounded",
  "rectangle",
  "pill",
  "diamond",
  "triangle",
  "pentagon",
  "parallelogram",
  "chevron",
  // Added in W1.13 (Insert ▸ Shapes ▸ Circle). Builds older than this one reject a
  // map containing it (error page, never an overwrite) — see storedContentSchema.
  "ellipse",
]);

// Absent/"medium" is the original node scale. "small"/"large" scale the card's text
// and width together so a mindmap can visually rank ideas (a big central concept vs.
// small supporting details) without changing any of the tree/link semantics.
export const nodeSizeSchema = z.enum(["small", "medium", "large"]);

export const labelAlignSchema = z.enum(["left", "center", "right"]);

export const nodeDataSchema = z.object({
  label: z.string().max(2000),
  color: z.string().max(20).optional(),
  // A text box's own text colour (W1.14). Absent = the theme's text colour. Only
  // text boxes offer it; on them `color` stays the colour of their branch lines.
  textColor: z.string().max(20).optional(),
  icon: z.string().max(50).optional(),
  collapsed: z.boolean().optional(),
  shape: nodeShapeSchema.optional(),
  size: nodeSizeSchema.optional(),
  // Explicit label font size (px), overriding both the small/medium/large preset and
  // the dynamic size a manually-resized node would otherwise get (see
  // dynamicFontSize in node-style.ts) — set only once the user adjusts it via the
  // text-size control; absent means "let the node's own size drive it," same
  // fallback convention as size above.
  // Max 160 since 2b-8 (corner drags scale text); older builds refuse above 64.
  fontSize: z.number().min(10).max(160).optional(),
  // Bold label (2b-7). Absent = the kind's own look (a sticky's text is already
  // semibold, other kinds regular); false only matters on a sticky (regular text).
  bold: z.boolean().optional(),
  // Label alignment (2b-7). Absent = the kind's own: left, centred in a polygon
  // shape, and on a sticky centred while its text is short (stickyTextCentered).
  align: labelAlignSchema.optional(),
  // Renders the node as just its uploaded image (no label row, color dot, or card
  // chrome) — set when a node is created via "Add file" with an image upload
  // (see fileOnly below for a non-image upload through that same entry point).
  // It's still an ordinary node otherwise (draggable, connectable, deletable), and
  // keeps its label (the original filename) for the outline view, exports, and
  // accessibility.
  imageOnly: z.boolean().optional(),
  // Renders the node as just its bare label — no card background/border/shadow or
  // color dot — for dropping a free-floating annotation onto the canvas. Set when
  // created via "Add text"; otherwise an ordinary node (draggable, connectable,
  // resizable, deletable) like any other.
  textOnly: z.boolean().optional(),
  // Renders the node as a solid-color block (its `color`, full-bleed, no card
  // border/shadow) with just its label on top — a sticky note. Set when created
  // via "Add sticky note"; otherwise an ordinary node like any other.
  sticky: z.boolean().optional(),
  // Renders the node as a compact file chip (icon + filename + size, no image
  // preview) — set when a node is created via "Add file" for a non-image upload.
  // The uploaded file itself lives in the usual attachments list; this only flags
  // how the node displays on the canvas.
  fileOnly: z.boolean().optional(),
  // Markdown-capable free text, rendered via react-markdown in the inspector panel
  // and presentation mode. Capped for the same DoS-hardening reason array sizes are.
  note: z.string().max(10_000).optional(),
  task: taskSchema.optional(),
  // How this node's tree was last tidied (read on roots only) — decides which sides
  // its branch lines leave from (see lib/mindmap/edge-docking.ts). Absent on maps
  // tidied before this existed; those infer it from where the children sit.
  layout: z.enum(["LR", "TB", "radial"]).optional(),
  // Locked (3-1): stays where it is, at its size — it can't be dragged, resized or
  // deleted, but can still be selected, edited and styled. Copies arrive unlocked.
  locked: z.boolean().optional(),
  // A frame (3-3): a titled, tinted region behind ideas (title in `label`, tint in
  // `color`, size in width/height); never part of the tree. See lib/mindmap/frames.ts.
  // Older builds keep it (data passes through) and draw a large card.
  frame: z.boolean().optional(),
  // A vertical branch (3-4): on a main idea's direct child, it grows up or down from
  // the main idea, org-chart style, instead of to a side. Read only under a main idea
  // whose tree reads left-right (see lib/mindmap/edge-docking.ts readTrees). Older
  // builds keep it (data passes through) and treat the idea as a side branch.
  branch: z.enum(["up", "down"]).optional(),
});

export const mindmapNodeSchema = z.object({
  id: z.string(),
  // @xyflow/react's Node<T, "mindmapNode"> requires `type` as a non-optional literal
  // (unlike Edge<T, "mindmapEdge">, which keeps it optional) — required here to match.
  type: z.literal("mindmapNode"),
  position: z.object({ x: z.number(), y: z.number() }),
  // Explicit rendered dimensions, set only when a node is manually resized (currently
  // image nodes, via NodeResizer). React Flow stores these as top-level Node props, so
  // they live here rather than in `data`; capped for the same DoS reason array sizes
  // are. Absent = content-sized (every text node, and an image node until first resize).
  width: z.number().positive().max(10_000).optional(),
  height: z.number().positive().max(10_000).optional(),
  // Layer (3-1): Bring to front / Send to back. React Flow's own top-level prop —
  // higher draws above, absent = 0, ties in map order. Set only on the ideas moved,
  // so nodes[] (the outline and export order) never changes.
  zIndex: z.number().int().min(-1_000_000).max(1_000_000).optional(),
  data: nodeDataSchema,
});

// How a link looks (2b-1). Absent = the original link: no arrowheads, a dashed line,
// grey. Older builds keep these when they re-save a map (edge data passes through).
export const edgeMarkerSchema = z.enum(["none", "arrow"]);
export const edgeLineSchema = z.enum(["dashed", "solid"]);
export const EDGE_LABEL_MAX = 200;

export const edgeDataSchema = z.object({
  depth: z.number().optional(),
  // A link's own colour (one of the branch colours). Absent = the default grey.
  colorOverride: z.string().max(20).optional(),
  // Absent/"hierarchy" = a structural parent→child edge (drives layout, export, and
  // subtree delete/collapse). "link" = a free-form relationship line the user drew by
  // dragging between two nodes' handles — purely cosmetic, ignored by every tree-utils
  // helper so it never affects layout, forest-root detection, or cascade delete.
  kind: z.enum(["hierarchy", "link"]).optional(),
  // Words on the link, shown in a small pill at its middle.
  label: z.string().max(EDGE_LABEL_MAX).optional(),
  // Arrowheads at the source / target end.
  startMarker: edgeMarkerSchema.optional(),
  endMarker: edgeMarkerSchema.optional(),
  line: edgeLineSchema.optional(),
});

export const mindmapEdgeSchema = z.object({
  id: z.string(),
  type: z.literal("mindmapEdge").optional(),
  source: z.string(),
  target: z.string(),
  // Which side of the node the connector was dragged from/to (e.g. "top", "bottom") —
  // only ever set on "link" edges, since hierarchy edges always use the default
  // Left/Right handles and render fine without an explicit handle id.
  sourceHandle: z.string().max(20).nullable().optional(),
  targetHandle: z.string().max(20).nullable().optional(),
  data: edgeDataSchema.optional(),
});

export const viewportSchema = z.object({
  x: z.number(),
  y: z.number(),
  zoom: z.number(),
});

// Capped array sizes double as basic DoS hardening for the autosave endpoint.
export const mindmapContentSchema = z.object({
  nodes: z.array(mindmapNodeSchema).max(2000),
  edges: z.array(mindmapEdgeSchema).max(4000),
  viewport: viewportSchema.optional(),
});

export type MindmapContentInput = z.infer<typeof mindmapContentSchema>;

// What the app accepts when it READS or SAVES stored content — forward-compatible
// with maps written by newer versions, so opening one here and editing it never
// silently drops what the newer version added:
// - `shape` may be any short string; an unknown one is kept as-is and drawn as the
//   default rounded card (toKnownShape in lib/mindmap/shapes.ts).
// - a link's `startMarker`/`endMarker`/`line` may be any short string too; an unknown
//   one is kept and drawn as the default (resolveEdgeLook in lib/mindmap/edge-style.ts).
// - a label's `align` may be any short string; an unknown one is kept and drawn as
//   the kind's own alignment (labelAlign in lib/mindmap/node-style.ts).
// - node `data` and edge `data` keep keys this version doesn't know (passthrough).
// Everything else — caps, required fields, the top-level node/edge objects (which
// still drop React Flow's runtime fields like `selected`) — is as strict as
// mindmapContentSchema. TypeScript types still come from the strict schemas above
// (hence the cast): code in this version only ever reads the fields it knows.
const storedShapeSchema = z.union([nodeShapeSchema, z.string().max(30)]);
const storedNodeSchema = mindmapNodeSchema.extend({
  data: nodeDataSchema
    .extend({
      shape: storedShapeSchema.optional(),
      // An alignment from a newer version is kept and drawn as the default.
      align: z.union([labelAlignSchema, z.string().max(20)]).optional(),
    })
    .passthrough(),
});
const storedEdgeSchema = mindmapEdgeSchema.extend({
  data: edgeDataSchema
    .extend({
      startMarker: z.union([edgeMarkerSchema, z.string().max(30)]).optional(),
      endMarker: z.union([edgeMarkerSchema, z.string().max(30)]).optional(),
      line: z.union([edgeLineSchema, z.string().max(30)]).optional(),
    })
    .passthrough()
    .optional(),
});
export const storedContentSchema = z.object({
  nodes: z.array(storedNodeSchema).max(2000),
  edges: z.array(storedEdgeSchema).max(4000),
  viewport: viewportSchema.optional(),
}) as unknown as typeof mindmapContentSchema;

export const createMindmapSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  // Optional starter template id (see lib/mindmap/templates.ts). An unknown id is
  // simply ignored by the create route, which falls back to the default seed.
  templateId: z.string().max(50).optional(),
  // A new map's content from the Import dialog's "Open as a new map" (2b-15),
  // accepted exactly as a save would accept it. Takes precedence over a template.
  content: storedContentSchema.optional(),
});

export const updateMindmapSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  content: storedContentSchema.optional(),
  // ISO timestamp of the version the client last synced. Required (and enforced) only
  // when `content` is present — see lib/mindmap/update-content.ts. Title-only requests
  // (e.g. a dashboard rename) skip the concurrency check entirely since they can't
  // clobber someone else's in-progress canvas edits.
  clientUpdatedAt: z.string().optional(),
  // Size-capped base64 data URL; oversized thumbnails are dropped, not rejected —
  // see the PATCH handler.
  thumbnail: z.string().max(200_000).nullable().optional(),
});
