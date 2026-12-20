import { describe, it, expect } from "vitest";

import { branchStrokeColor } from "@/lib/mindmap/color";

describe("branchStrokeColor", () => {
  it("a branch takes its parent's colour", () => {
    expect(branchStrokeColor({ label: "p", color: "#6366f1" }, { label: "c", color: "#ec4899" })).toBe("#6366f1");
  });

  it("under a pastel note it takes the child's colour (a yellow line would vanish on white)", () => {
    expect(branchStrokeColor({ label: "n", sticky: true, color: "#fff3a3" }, { label: "c", color: "#ec4899" })).toBe(
      "#ec4899",
    );
  });

  it("a note in a palette colour (every note made before paper colours) keeps its look", () => {
    expect(branchStrokeColor({ label: "n", sticky: true, color: "#f59e0b" }, { label: "c", color: "#ec4899" })).toBe(
      "#f59e0b",
    );
  });

  it("falls back to the muted foreground when there's no colour to use", () => {
    expect(branchStrokeColor(undefined, undefined)).toBe("var(--muted-foreground)");
    expect(branchStrokeColor({ label: "n", sticky: true, color: "#fff3a3" }, { label: "c" })).toBe(
      "var(--muted-foreground)",
    );
  });
});
