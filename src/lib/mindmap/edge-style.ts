import { EDGE_LABEL_MAX } from "@/lib/validations/mindmap";
import type { MindmapEdgeData } from "@/types/mindmap";

// How a line between two ideas is drawn (2b-1). Every field a link doesn't set
// falls back to the look links have always had — a grey dashed curve, no arrowheads —
// so maps saved before this existed look exactly the same.

export const LINK_DASH = "6 4";
export const LINK_STROKE = "var(--muted-foreground)";
const SELECTED_STROKE = "var(--primary)";

export type EdgeMarker = "none" | "arrow";
export type EdgeLine = "dashed" | "solid";
export type ArrowEnds = "none" | "end" | "start" | "both";

export interface EdgeLook {
  stroke: string;
  strokeWidth: number;
  dash: string | undefined;
  /** Arrowhead where the line leaves its source / reaches its target. */
  start: boolean;
  end: boolean;
  /** A soft band behind a selected link, so a coloured link keeps its own colour. */
  halo: boolean;
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** A colour this app can draw: a #rgb/#rrggbb hex. Anything else (e.g. from a
 * newer build or a hand-edited file) is ignored rather than passed into a style. */
export function edgeColor(value: unknown): string | undefined {
  return typeof value === "string" && HEX.test(value) ? value : undefined;
}

export function resolveEdgeLook(
  data: MindmapEdgeData | undefined,
  { branchColor, selected = false }: { branchColor: string; selected?: boolean },
): EdgeLook {
  const isLink = data?.kind === "link";
  const own = edgeColor(data?.colorOverride);
  // Values this build doesn't know (stored by a newer one) draw as the default.
  const line: EdgeLine = data?.line === "solid" || data?.line === "dashed" ? data.line : isLink ? "dashed" : "solid";
  const start = data?.startMarker === "arrow";
  const end = data?.endMarker === "arrow";
  const dash = line === "dashed" ? LINK_DASH : undefined;
  if (!isLink) {
    return { stroke: own ?? branchColor, strokeWidth: 2.5, dash, start, end, halo: false };
  }
  return {
    stroke: own ?? (selected ? SELECTED_STROKE : LINK_STROKE),
    strokeWidth: selected ? 2.5 : 2,
    dash,
    start,
    end,
    halo: selected,
  };
}

export function arrowEnds(data: MindmapEdgeData | undefined): ArrowEnds {
  const start = data?.startMarker === "arrow";
  const end = data?.endMarker === "arrow";
  return start && end ? "both" : start ? "start" : end ? "end" : "none";
}

/** The marker fields for a choice in the Arrows menu ("none" clears both). */
export function arrowPatch(ends: ArrowEnds): Pick<MindmapEdgeData, "startMarker" | "endMarker"> {
  return {
    startMarker: ends === "start" || ends === "both" ? "arrow" : undefined,
    endMarker: ends === "end" || ends === "both" ? "arrow" : undefined,
  };
}

/** A label as stored: one line, trimmed, at most EDGE_LABEL_MAX UTF-16 units
 * (the schema's limit) without splitting an emoji in half. */
export function clampEdgeLabel(text: string): string {
  return clipEdgeLabel(text.replace(/[\r\n\t]+/g, " ").trim()).trimEnd();
}

/** At most EDGE_LABEL_MAX UTF-16 units, never ending in half an emoji. For the
 * text box while typing (no trimming, so a space can be typed). */
export function clipEdgeLabel(text: string): string {
  let out = text.slice(0, EDGE_LABEL_MAX);
  const last = out.charCodeAt(out.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) out = out.slice(0, -1);
  return out;
}
