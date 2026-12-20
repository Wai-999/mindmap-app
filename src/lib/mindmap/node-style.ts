// Text size that actually tracks a node's own rendered height, rather than staying
// frozen at whatever the small/medium/large preset picked when the node was created
// — otherwise dragging a node much bigger via NodeResizer leaves its label looking
// tiny and lost inside the now-much-larger box. Linear fit anchored to the preset
// sizes' own typical heights (small ~36px → 12px text, large ~76px → 18px text),
// then keeps extrapolating past them as the box grows or shrinks.
export function dynamicFontSize(height: number): number {
  return Math.min(96, Math.max(11, height * 0.2 + 4));
}

export const DARK_TEXT = "#1f2937";
export const LIGHT_TEXT = "#ffffff";

function parseHex(hex: string): [number, number, number] | null {
  // #rgb, #rgba, #rrggbb or #rrggbbaa (alpha ignored: the fill is drawn opaque).
  const m = /^#(?:([0-9a-f]{3})[0-9a-f]?|([0-9a-f]{6})(?:[0-9a-f]{2})?)$/i.exec(hex.trim());
  if (!m) return null;
  const h = m[1] ? [...m[1]].map((c) => c + c).join("") : m[2];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

// WCAG 2.x relative luminance: sRGB channels linearised, then weighted by how
// bright each primary looks to the eye.
function relativeLuminance([r, g, b]: [number, number, number]): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast ratio (1–21) between two #rgb/#rrggbb colours; NaN if either isn't one. */
export function contrastRatio(a: string, b: string): number {
  const ca = parseHex(a);
  const cb = parseHex(b);
  if (!ca || !cb) return Number.NaN;
  const la = relativeLuminance(ca);
  const lb = relativeLuminance(cb);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// Text colour for a solid fill (sticky notes): whichever of dark grey or white
// actually has more WCAG contrast against it. The old perceived-brightness (YIQ)
// cut-off put white on mid-tone fills like emerald, teal, pink, blue and red,
// where dark text measurably reads better. Anything that isn't a hex colour
// keeps the old fallback (white).
export function readableTextColor(hex: string): string {
  const dark = contrastRatio(hex, DARK_TEXT);
  const light = contrastRatio(hex, LIGHT_TEXT);
  if (Number.isNaN(dark)) return LIGHT_TEXT;
  return dark >= light ? DARK_TEXT : LIGHT_TEXT;
}
