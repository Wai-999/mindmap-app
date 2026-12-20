import { describe, it, expect } from "vitest";

import { NODE_COLORS, NODE_SWATCHES } from "@/lib/mindmap/defaults";
import {
  contrastRatio,
  DARK_TEXT,
  dynamicFontSize,
  LIGHT_TEXT,
  readableTextColor,
} from "@/lib/mindmap/node-style";

describe("dynamicFontSize (label text tracks a resized node's own height)", () => {
  it("returns roughly the small-preset size at a small node's typical height", () => {
    expect(dynamicFontSize(36)).toBeCloseTo(11.2, 1);
  });

  it("returns roughly the large-preset size at a large node's typical height", () => {
    expect(dynamicFontSize(76)).toBeCloseTo(19.2, 1);
  });

  it("grows past the large preset as a node is resized bigger", () => {
    expect(dynamicFontSize(200)).toBeGreaterThan(dynamicFontSize(76));
  });

  it("never goes below the 11px floor, even for a tiny/zero height", () => {
    expect(dynamicFontSize(0)).toBe(11);
    expect(dynamicFontSize(-50)).toBe(11);
  });

  it("never exceeds the 96px ceiling, even for a huge height", () => {
    expect(dynamicFontSize(10_000)).toBe(96);
  });
});

describe("contrastRatio (WCAG 2.x)", () => {
  it("spans 1:1 (same colour) to 21:1 (black on white), in either order", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 5);
    expect(contrastRatio("#6366f1", "#6366f1")).toBeCloseTo(1, 5);
  });

  it("reads #rgb shorthand the same as #rrggbb", () => {
    expect(contrastRatio("#fff", "#000")).toBeCloseTo(contrastRatio("#ffffff", "#000000"), 10);
  });

  it("is NaN for anything that isn't a hex colour", () => {
    expect(contrastRatio("red", "#ffffff")).toBeNaN();
    expect(contrastRatio("#12345", "#ffffff")).toBeNaN();
    expect(contrastRatio("#1234567", "#ffffff")).toBeNaN();
  });

  it("ignores an alpha byte (#rgba / #rrggbbaa)", () => {
    expect(contrastRatio("#000f", "#fff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#000000ff", "#ffffff")).toBeCloseTo(21, 5);
  });
});

describe("readableTextColor (WCAG contrast against a solid fill)", () => {
  it("picks dark text on a light background and white on a dark one", () => {
    expect(readableTextColor("#ffffff")).toBe(DARK_TEXT);
    expect(readableTextColor("#f59e0b")).toBe(DARK_TEXT);
    expect(readableTextColor("#000000")).toBe(LIGHT_TEXT);
    expect(readableTextColor("#6366f1")).toBe(LIGHT_TEXT);
  });

  it.each(NODE_SWATCHES.map((s) => [s.name, s.hex] as const))(
    "%s (%s): the chosen text colour is the higher-contrast of the two",
    (_name, hex) => {
      const chosen = readableTextColor(hex);
      const other = chosen === DARK_TEXT ? LIGHT_TEXT : DARK_TEXT;
      expect(contrastRatio(hex, chosen)).toBeGreaterThanOrEqual(contrastRatio(hex, other));
    },
  );

  it("mid-tone palette colours now get dark text (the documented visible change)", () => {
    const dark = NODE_SWATCHES.filter((s) => readableTextColor(s.hex) === DARK_TEXT).map((s) => s.name);
    expect(dark.sort()).toEqual(["Amber", "Blue", "Emerald", "Pink", "Red", "Teal"]);
  });

  it("anything that isn't a hex colour keeps the old fallback (white)", () => {
    expect(readableTextColor("red")).toBe(LIGHT_TEXT);
  });
});

describe("NODE_SWATCHES / NODE_COLORS", () => {
  it("keeps the same 8 hexes in the same order (saved maps and colour cycling depend on it)", () => {
    expect(NODE_COLORS).toEqual([
      "#6366f1",
      "#ec4899",
      "#f59e0b",
      "#10b981",
      "#3b82f6",
      "#8b5cf6",
      "#ef4444",
      "#14b8a6",
    ]);
    expect(NODE_SWATCHES.map((s) => s.hex)).toEqual(NODE_COLORS);
  });

  it("every swatch has a distinct, human name", () => {
    const names = NODE_SWATCHES.map((s) => s.name);
    expect(new Set(names).size).toBe(8);
    for (const n of names) expect(n).toMatch(/^[A-Z][a-z]+$/);
  });
});
