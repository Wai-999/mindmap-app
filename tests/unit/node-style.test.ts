import { describe, it, expect } from "vitest";

import { isNoteColor, NODE_COLORS, NODE_SWATCHES, NOTE_COLORS, NOTE_DEFAULT_COLOR, NOTE_SWATCHES } from "@/lib/mindmap/defaults";
import {
  contrastRatio,
  DARK_TEXT,
  dynamicFontSize,
  LIGHT_TEXT,
  readableTextColor,
  stickyFontSize,
  stickyTextCentered,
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

describe("NOTE_SWATCHES (sticky paper colours)", () => {
  it("defaults to soft yellow and lists yellow, peach, pink, mint, sky, lavender, grey", () => {
    expect(NOTE_DEFAULT_COLOR).toBe("#fff3a3");
    expect(NOTE_SWATCHES.map((s) => s.name)).toEqual(["Yellow", "Peach", "Pink", "Mint", "Sky", "Lavender", "Grey"]);
  });

  it("are strict #rrggbb", () => {
    for (const hex of NOTE_COLORS) expect(hex).toMatch(/^#[0-9a-f]{6}$/);
  });

  it.each(NOTE_SWATCHES.map((s) => [s.name, s.hex] as const))("%s takes dark text", (_n, hex) => {
    expect(readableTextColor(hex)).toBe(DARK_TEXT);
  });

  it("isNoteColor knows paper colours (any case) and nothing else", () => {
    expect(isNoteColor("#FFF3A3")).toBe(true);
    expect(isNoteColor("#f59e0b")).toBe(false);
    expect(isNoteColor(undefined)).toBe(false);
  });
});

describe("stickyFontSize (text fits the note)", () => {
  const fits = (w: number, h: number, text: string, f: number) => f >= 14 && f <= 40;

  it("a single word on a new 180px note is big but stays on one line", () => {
    const f = stickyFontSize(180, 180, "Important");
    // One unbreakable word must fit the ~148px line: 9 glyphs × 0.56em ≤ 148 × 0.92.
    expect(f).toBeGreaterThanOrEqual(24);
    expect(f).toBeLessThan(30);
  });

  it("never the old 40px-for-everything: a sentence shrinks, a paragraph shrinks more", () => {
    const word = stickyFontSize(180, 180, "Ship it");
    const sentence = stickyFontSize(180, 180, "Book flights before the end of the month");
    const paragraph = stickyFontSize(
      180,
      180,
      "Book flights before the end of the month, check visa rules for every stop, and share the plan with everyone",
    );
    expect(word).toBeGreaterThan(sentence);
    expect(sentence).toBeGreaterThan(paragraph);
    expect(paragraph).toBeGreaterThanOrEqual(14);
  });

  it("an empty note gets a modest size its placeholder fits at", () => {
    expect(stickyFontSize(180, 180, "")).toBe(24);
    expect(stickyFontSize(180, 180, "   ")).toBe(24);
    expect(stickyFontSize(100, 80, "")).toBeLessThan(24);
  });

  it("stays within 14–40 however short or long the text", () => {
    expect(stickyFontSize(400, 400, "Hi")).toBe(40);
    expect(stickyFontSize(180, 180, "word ".repeat(200))).toBe(14);
    for (const t of ["", "a", "x".repeat(30), "line\n".repeat(12)]) {
      expect(fits(180, 180, t, stickyFontSize(180, 180, t))).toBe(true);
    }
  });

  it("a bigger note never gets smaller text", () => {
    const text = "Check visa rules for every stop";
    expect(stickyFontSize(320, 320, text)).toBeGreaterThanOrEqual(stickyFontSize(180, 180, text));
  });

  it("line breaks take rows", () => {
    expect(stickyFontSize(180, 180, "a\nb\nc\nd\ne")).toBeLessThan(stickyFontSize(180, 180, "a b c d e"));
  });

  it("long Burmese gets smaller text than Latin of the same length, and still fits", () => {
    const burmese = "ခရီးစဉ်အတွက် လေယာဉ်လက်မှတ်များကို လကုန်မတိုင်မီ ဝယ်ယူရန် လိုအပ်ပါသည်";
    const latin = "x".repeat([...burmese].length);
    const fb = stickyFontSize(180, 180, burmese);
    expect(fb).toBeGreaterThanOrEqual(14);
    expect(fb).toBeLessThan(40);
    // Burmese runs can break between syllables, so even with no spaces it never
    // falls to the floor the way one unbreakable Latin string does.
    expect(stickyFontSize(180, 180, latin)).toBeLessThanOrEqual(fb);
  });
});

describe("stickyTextCentered", () => {
  it("centres a short single line and left-aligns anything longer or multi-line", () => {
    expect(stickyTextCentered("")).toBe(true);
    expect(stickyTextCentered("Important")).toBe(true);
    expect(stickyTextCentered("x".repeat(60))).toBe(true);
    expect(stickyTextCentered("x".repeat(61))).toBe(false);
    expect(stickyTextCentered("two\nlines")).toBe(false);
  });
});
