import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

// The elevation scale and React Flow's theme mapping are plain CSS, so guard the
// contract text-wise: every level exists in BOTH themes (a level missing from
// .dark would silently fall back to the light shadow on a dark canvas), and the
// canvas chrome reads the app's tokens rather than React Flow's fixed palette.
const css = readFileSync(path.resolve(__dirname, "../../src/app/globals.css"), "utf8");

function block(selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  expect(start, `${selector} block`).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf("\n}", start));
}

const LEVELS = ["--elev-1", "--elev-2", "--elev-3", "--elev-note", "--elev-filter"];
// The light theme's block is shared with the copy exports are drawn from (2b-14), so a
// picture of the map can never drift from the light theme.
const LIGHT = ":root,\n.mm-export-light";

describe("theme tokens", () => {
  it("defines every elevation level for light and dark", () => {
    for (const sel of [LIGHT, ".dark"]) {
      const b = block(sel);
      for (const level of LEVELS) expect(b, `${level} in ${sel}`).toContain(`${level}:`);
    }
  });

  it("the polygon level is a filter, the others are box-shadows", () => {
    for (const sel of [LIGHT, ".dark"]) {
      const filter = block(sel).match(/--elev-filter:([^;]+);/)?.[1] ?? "";
      expect(filter.trim().startsWith("drop-shadow(")).toBe(true);
    }
  });

  it("exports are drawn in the light theme: the export copy shares :root's block and restates the text colour", () => {
    expect(block(LIGHT)).toContain("--background: oklch(1 0 0);");
    // Its own block is the second place it opens one (the first is the shared one).
    const scopes = css.split("\n.mm-export-light {").slice(1).map((rest) => rest.slice(0, rest.indexOf("\n}")));
    expect(scopes).toHaveLength(2);
    expect(scopes[1]).toContain("color: var(--foreground);");
    expect(scopes[1]).toContain("color-scheme: light;");
  });

  it("exposes shadow-elev-* utilities", () => {
    for (const n of ["1", "2", "3", "note"]) expect(css).toContain(`--shadow-elev-${n}: var(--elev-${n});`);
  });

  it("points React Flow's Controls, MiniMap and dots at theme tokens", () => {
    const rf = block(".react-flow");
    for (const name of [
      "--xy-controls-button-background-color",
      "--xy-controls-button-color",
      "--xy-controls-button-border-color",
      "--xy-minimap-background-color",
      "--xy-minimap-mask-background-color",
      "--xy-background-pattern-color",
    ]) {
      expect(rf).toMatch(new RegExp(`${name}:[^;]*var\\(--`));
    }
  });

  it("the MiniMap no longer forces its background with an !important class", () => {
    const canvas = readFileSync(path.resolve(__dirname, "../../src/components/editor/mindmap-canvas.tsx"), "utf8");
    expect(canvas).not.toContain("bg-card!");
  });
});
