import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import {
  exportToSlides,
  fitTitleSize,
  graphemes,
  MYANMAR_GRAPHEME_WEIGHT,
  resetGraphemeSegmenter,
  titleWeight,
} from "@/lib/mindmap/to-slides";
import { PresentationOverlay } from "@/components/editor/presentation/presentation-overlay";
import { useEditorStore } from "@/store/editor-store";
import type { MindmapEdge, MindmapNode, MindmapNodeData } from "@/types/mindmap";

afterEach(() => cleanup());

const idea = (id: string, label: string, extra: Partial<MindmapNodeData> = {}): MindmapNode => ({
  id,
  type: "mindmapNode",
  position: { x: 0, y: 0 },
  data: { label, ...extra },
});
const branch = (source: string, target: string): MindmapEdge => ({ id: `e_${source}_${target}`, type: "mindmapEdge", source, target });

// "ပရောဂျက်" (project): eight code points, five graphemes — ပ, ရေ, ာ, ဂျ, က် (Unicode
// lets ာ and း stand alone: they take their own room to the right).
const PROJECT = "\u1015\u101b\u1031\u102c\u1002\u103b\u1000\u103a";
const PROJECT_GRAPHEMES = ["\u1015", "\u101b\u1031", "\u102c", "\u1002\u103b", "\u1000\u103a"];
// "ခရီး" (trip): ခ, ရီ, း.
const TRIP = "\u1001\u101b\u102e\u1038";
// "ကြို": one grapheme, four code points.
const KYO = "\u1000\u103c\u102d\u102f";
const SAMPLES = [PROJECT, TRIP, KYO, "\u1019\u103c\u1014\u103a\u1019\u102c\u1014\u102d\u102f\u1004\u103a\u1004\u1036", "ae\u0301 x"];

describe("a slide's colour", () => {
  it("is the idea's own colour, and absent when the idea has none", () => {
    const slides = exportToSlides({ nodes: [idea("a", "A", { color: "#ec4899" }), idea("b", "B")], edges: [branch("a", "b")] });
    expect(slides.map((s) => s.color)).toEqual(["#ec4899", undefined]);
  });
});

describe("a slide's title", () => {
  it("an empty picture or file idea is named what it is; any other empty idea stays Untitled idea", () => {
    const nodes = [idea("p", "", { imageOnly: true }), idea("f", "", { fileOnly: true }), idea("u", ""), idea("n", "Named", { imageOnly: true })];
    expect(exportToSlides({ nodes, edges: [] }).map((s) => s.label)).toEqual(["Image", "File", "Untitled idea", "Named"]);
  });
});

describe("counting letters as a reader sees them", () => {
  it("keeps a Burmese letter with the signs stacked on it, as Unicode does", () => {
    expect(graphemes(PROJECT)).toEqual(PROJECT_GRAPHEMES);
    expect(graphemes(TRIP)).toHaveLength(3);
    expect(graphemes(KYO)).toEqual([KYO]);
  });

  it("counts an accented letter or a joined emoji as one", () => {
    expect(graphemes("e\u0301")).toHaveLength(1);
    expect(graphemes("\u{1F468}\u200D\u{1F469}\u200D\u{1F467}")).toHaveLength(1);
  });

  describe("without Intl.Segmenter (older engines)", () => {
    const withSegmenter = SAMPLES.map((s) => graphemes(s));
    beforeEach(() => {
      vi.stubGlobal("Intl", { Segmenter: undefined });
      resetGraphemeSegmenter();
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      resetGraphemeSegmenter();
    });

    it("splits Burmese and accented text just as Intl.Segmenter does", () => {
      expect(typeof Intl.Segmenter).toBe("undefined");
      expect(SAMPLES.map((s) => graphemes(s))).toEqual(withSegmenter);
      expect(graphemes(PROJECT)).toEqual(PROJECT_GRAPHEMES);
      expect(graphemes("\u1000\u102b\u1038")).toEqual(["\u1000", "\u102b", "\u1038"]);
    });

    it("is really the fallback: a joined emoji, which only Intl.Segmenter keeps whole, comes apart", () => {
      expect(graphemes("\u{1F468}\u200D\u{1F469}")).toEqual(["\u{1F468}", "\u200D", "\u{1F469}"]);
    });

    it("never glues a sign onto nothing", () => {
      expect(graphemes("\u0301a")).toEqual(["\u0301", "a"]);
    });
  });
});

describe("how much room a title needs", () => {
  it("a Latin letter counts 1, a Burmese one more, spaces at the ends nothing", () => {
    expect(titleWeight("Trip")).toBe(4);
    expect(titleWeight(TRIP)).toBe(3 * MYANMAR_GRAPHEME_WEIGHT);
    expect(titleWeight(`  ${TRIP} Trip \n`)).toBe(3 * MYANMAR_GRAPHEME_WEIGHT + 1 + 4);
    expect(MYANMAR_GRAPHEME_WEIGHT).toBe(1.5);
  });

  it("steps the size down as a title gets longer", () => {
    const sized = (n: number) => fitTitleSize("x".repeat(n));
    expect([1, 12].map(sized)).toEqual(["text-6xl", "text-6xl"]);
    expect([13, 24].map(sized)).toEqual(["text-5xl", "text-5xl"]);
    expect([25, 48].map(sized)).toEqual(["text-4xl", "text-4xl"]);
    expect([49, 96].map(sized)).toEqual(["text-3xl", "text-3xl"]);
    expect([97, 400].map(sized)).toEqual(["text-2xl", "text-2xl"]);
  });

  it("a Burmese title steps down sooner than a Latin one with as many letters", () => {
    const burmese = (n: number) => "\u1000".repeat(n);
    expect(fitTitleSize(burmese(8))).toBe("text-6xl"); // 12
    expect(fitTitleSize(burmese(9))).toBe("text-5xl"); // 13.5
    expect(fitTitleSize("x".repeat(9))).toBe("text-6xl");
    // Counted by graphemes, not code points: eight ကြို are 32 code points.
    expect(fitTitleSize(KYO.repeat(8))).toBe("text-6xl");
  });
});

describe("presenting", () => {
  beforeEach(() => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ attachments: [] })))));
  afterEach(() => vi.unstubAllGlobals());

  function present(nodes: MindmapNode[], edges: MindmapEdge[] = []) {
    useEditorStore.getState().loadMindmap({ id: "m1", title: "T", nodes, edges, updatedAt: new Date().toISOString() });
    return render(<PresentationOverlay endpoint="/api/mindmaps/m1" onClose={() => {}} />);
  }
  const body = (c: HTMLElement) => c.querySelector<HTMLElement>("[data-slide-body]")!;
  const accent = (c: HTMLElement) => c.querySelector<HTMLElement>("[data-slide-accent]");

  it("sizes the title to fit and marks a Burmese one as Burmese", () => {
    present([idea("a", "Trip"), idea("b", `${PROJECT} ${"a much longer English title here"}`)], [branch("a", "b")]);
    const short = screen.getByRole("heading", { level: 1 });
    expect(short.className.split(" ")).toContain("text-6xl");
    expect(short.getAttribute("lang")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Next slide" }));
    const long = screen.getByRole("heading", { level: 1 });
    expect(long.className.split(" ")).toContain("text-4xl");
    expect(long.getAttribute("lang")).toBe("my");
    expect(long.className).toMatch(/leading-\[1\.6\]/);
  });

  it("shows the idea's colour as an accent above the title, hidden from screen readers", () => {
    const { container } = present([idea("a", "A", { color: "#6366f1" }), idea("b", "B")], [branch("a", "b")]);
    expect(accent(container)!.style.backgroundColor).toBe("rgb(99, 102, 241)");
    expect(accent(container)!.getAttribute("aria-hidden")).toBe("true");
    expect(accent(container)!.nextElementSibling?.tagName).toBe("H1");
    fireEvent.click(screen.getByRole("button", { name: "Next slide" }));
    expect(accent(container)).toBeNull();
  });

  it("fades each new slide in, only when motion is welcome", () => {
    const { container } = present([idea("a", "A"), idea("b", "B")], [branch("a", "b")]);
    const first = body(container);
    const classes = first.className.split(" ");
    expect(classes).toEqual(expect.arrayContaining(["motion-safe:animate-in", "motion-safe:fade-in", "motion-safe:duration-150"]));
    expect(classes.filter((c) => /^(animate-|fade-|duration-)/.test(c))).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Next slide" }));
    expect(body(container)).not.toBe(first); // a fresh element, so the fade plays again
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("B");
  });

  it("keeps the same slide in place while its idea is edited", () => {
    const { container } = present([idea("a", "A")]);
    const first = body(container);
    act(() => useEditorStore.getState().updateNodeLabel("a", "A, renamed"));
    expect(body(container)).toBe(first);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("A, renamed");
  });

  it("clicking the slide still moves on", () => {
    const { container } = present([idea("a", "A"), idea("b", "B")], [branch("a", "b")]);
    fireEvent.click(body(container));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("B");
  });
});
