import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";

// A stand-in for pptxgenjs that records every slide and what was put on it.
const made = vi.hoisted(() => ({ decks: [] as Array<{ layout?: string; title?: string; slides: Array<{ kind: string; text?: string; opts: Record<string, unknown> }[]> }> }));
vi.mock("pptxgenjs", () => ({
  default: class {
    layout?: string;
    title?: string;
    ShapeType = { rect: "rect" };
    slides: Array<{ kind: string; text?: string; opts: Record<string, unknown> }[]> = [];
    constructor() {
      made.decks.push(this);
    }
    addSlide() {
      const items: { kind: string; text?: string; opts: Record<string, unknown> }[] = [];
      this.slides.push(items);
      return {
        addText: (text: string, opts: Record<string, unknown>) => items.push({ kind: "text", text, opts }),
        addImage: (opts: Record<string, unknown>) => items.push({ kind: "image", opts }),
        addShape: (shape: string, opts: Record<string, unknown>) => items.push({ kind: shape, opts }),
      };
    }
    async write() {
      return new Blob(["pptx"]);
    }
  },
}));

import {
  ACCENT_BOX,
  containBox,
  exportToPptx,
  loadSlideImage,
  SLIDE_H,
  SLIDE_W,
  slideLayout,
  TITLE_BOX,
  type Box,
  type SlideImage,
} from "@/lib/export/to-pptx";
import type { MindmapEdge, MindmapNode, MindmapNodeData } from "@/types/mindmap";

afterEach(() => {
  made.decks.length = 0;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const idea = (id: string, label: string, extra: Partial<MindmapNodeData> = {}): MindmapNode => ({
  id,
  type: "mindmapNode",
  position: { x: 0, y: 0 },
  data: { label, ...extra },
});
const branch = (source: string, target: string): MindmapEdge => ({ id: `e_${source}_${target}`, type: "mindmapEdge", source, target });
const boxOf = (opts: Record<string, unknown>): Box => ({ x: opts.x as number, y: opts.y as number, w: opts.w as number, h: opts.h as number });
const inside = (b: Box) => b.x >= 0 && b.y >= 0 && b.x + b.w <= SLIDE_W + 1e-9 && b.y + b.h <= SLIDE_H + 1e-9;
const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const WIDE: SlideImage = { data: "data:image/png;base64,AAAA", width: 1600, height: 900 };
const TALL: SlideImage = { data: "data:image/jpeg;base64,BBBB", width: 600, height: 1200 };

// root (note + picture), a (note only), b (picture only), c (neither), d (Burmese, colour).
function deck() {
  const nodes = [
    idea("root", "Economy", { note: "GDP = C + I + G", color: "#6366f1" }),
    idea("a", "Inflation", { note: "Prices rise" }),
    idea("b", "Chart"),
    idea("c", "Plain"),
    idea("d", "\u101d\u101a\u103a\u101c\u102d\u102f\u1021\u102c\u1038", { note: "\u1008\u1031\u1038", color: "red" }),
  ];
  const edges = ["a", "b", "c", "d"].map((t) => branch("root", t));
  const attachments = [
    { nodeId: "root", url: "/a/wide.png", mimeType: "image/png" },
    { nodeId: "b", url: "/a/tall.jpg", mimeType: "image/jpeg" },
  ];
  return { content: { nodes, edges }, attachments };
}
async function exported(load: (url: string) => Promise<SlideImage | null> = async (url) => (url.includes("wide") ? WIDE : TALL)) {
  const { content, attachments } = deck();
  const blob = await exportToPptx("Economy", content, attachments, load);
  return { blob, pptx: made.decks[0] };
}

describe("PowerPoint layout", () => {
  it("is an explicit 16:9 deck, one slide per idea in presentation order", async () => {
    const { blob, pptx } = await exported();
    expect(blob).toBeInstanceOf(Blob);
    expect(pptx.layout).toBe("LAYOUT_16x9");
    expect([SLIDE_W, SLIDE_H]).toEqual([10, 5.625]);
    expect(pptx.title).toBe("Economy");
    expect(pptx.slides.map((s) => s.find((i) => i.kind === "text")!.text)).toEqual([
      "Economy",
      "Inflation",
      "Chart",
      "Plain",
      "\u101d\u101a\u103a\u101c\u102d\u102f\u1021\u102c\u1038",
    ]);
  });

  it("everything on every slide sits inside the slide", async () => {
    const { pptx } = await exported();
    const all = pptx.slides.flat();
    expect(all.length).toBeGreaterThan(10);
    for (const item of all) expect(inside(boxOf(item.opts)), JSON.stringify(item)).toBe(true);
    expect(inside(TITLE_BOX) && inside(ACCENT_BOX)).toBe(true);
  });

  it("note and picture side by side: note left, picture right, never overlapping, neither on the title", async () => {
    const { pptx } = await exported();
    const [first] = pptx.slides;
    const note = boxOf(first.find((i) => i.kind === "text" && i.text === "GDP = C + I + G")!.opts);
    const picture = boxOf(first.find((i) => i.kind === "image")!.opts);
    expect(note.x + note.w).toBeLessThanOrEqual(picture.x);
    expect(overlap(note, picture)).toBe(false);
    // Two equal columns with a 0.3in gap, under the title, inside the 0.5in margins.
    const { note: left, image: right } = slideLayout(true, true);
    expect(left).toEqual({ x: 0.5, y: 1.5, w: 4.35, h: 3.625 });
    expect(right!.x).toBeCloseTo(5.15);
    expect({ ...right, x: 0 }).toEqual({ x: 0, y: 1.5, w: 4.35, h: 3.625 });
    expect(overlap(note, TITLE_BOX) || overlap(picture, TITLE_BOX)).toBe(false);
  });

  it("a note alone or a picture alone takes the full width", async () => {
    const { pptx } = await exported();
    const note = boxOf(pptx.slides[1].find((i) => i.text === "Prices rise")!.opts);
    expect(note).toEqual(slideLayout(true, false).note);
    expect(note.w).toBeCloseTo(SLIDE_W - 1);
    const area = slideLayout(false, true).image!;
    expect(area).toEqual({ x: 0.5, y: 1.5, w: 9, h: 3.625 });
    expect(slideLayout(true, false).note).toEqual(area);
    expect(slideLayout(false, false)).toEqual({});
    const picture = boxOf(pptx.slides[2].find((i) => i.kind === "image")!.opts);
    expect(picture.h).toBeCloseTo(area.h); // a tall picture fills the height …
    expect(picture.x + picture.w / 2).toBeCloseTo(area.x + area.w / 2); // … centred across
    expect(pptx.slides[3].map((i) => i.kind)).toEqual(["text"]);
  });

  it("pictures are embedded as data, keeping their shape", async () => {
    const { pptx } = await exported();
    const wide = pptx.slides[0].find((i) => i.kind === "image")!.opts;
    expect(wide.data).toBe(WIDE.data);
    expect(wide.path).toBeUndefined();
    expect((wide.w as number) / (wide.h as number)).toBeCloseTo(1600 / 900);
    const tall = pptx.slides[2].find((i) => i.kind === "image")!.opts;
    expect((tall.w as number) / (tall.h as number)).toBeCloseTo(600 / 1200);
  });

  it("a picture that can't be read is left out; the note then takes the full width", async () => {
    const { pptx } = await exported(async () => null);
    expect(pptx.slides.flat().some((i) => i.kind === "image")).toBe(false);
    expect(boxOf(pptx.slides[0].find((i) => i.text === "GDP = C + I + G")!.opts)).toEqual(slideLayout(true, false).note);
  });

  it("the idea's colour as an accent bar, only for a #rrggbb colour", async () => {
    const { pptx } = await exported();
    const bar = pptx.slides[0].find((i) => i.kind === "rect")!;
    expect(boxOf(bar.opts)).toEqual(ACCENT_BOX);
    // A thin bar just above the title, never on it.
    expect(ACCENT_BOX).toEqual({ x: 0.5, y: 0.3, w: 0.8, h: 0.06 });
    expect(ACCENT_BOX.y + ACCENT_BOX.h).toBeLessThanOrEqual(TITLE_BOX.y);
    expect(bar.opts.fill).toEqual({ color: "6366f1" });
    expect(pptx.slides[4].some((i) => i.kind === "rect")).toBe(false); // "red"
    expect(pptx.slides[1].some((i) => i.kind === "rect")).toBe(false); // none
  });

  it("Burmese text is marked Burmese, so PowerPoint picks a Burmese font; text shrinks to fit", async () => {
    const { pptx } = await exported();
    const burmese = pptx.slides[4].filter((i) => i.kind === "text");
    expect(burmese.map((i) => i.opts.lang)).toEqual(["my-MM", "my-MM"]);
    const english = pptx.slides[1].filter((i) => i.kind === "text");
    expect(english.map((i) => i.opts.lang)).toEqual([undefined, undefined]);
    for (const t of pptx.slides.flat().filter((i) => i.kind === "text")) expect(t.opts.fit).toBe("shrink");
  });

  it("an empty map still gives one title slide", async () => {
    await exportToPptx("Empty", { nodes: [], edges: [] }, [], async () => null);
    expect(made.decks[0].slides).toHaveLength(1);
    expect(made.decks[0].slides[0][0]).toMatchObject({ kind: "text", text: "Empty" });
  });

  it("each picture is loaded once, all at the same time", async () => {
    const load = vi.fn<(url: string) => Promise<SlideImage>>(async () => WIDE);
    await exported(load);
    expect(load.mock.calls.map((c) => c[0]).sort()).toEqual(["/a/tall.jpg", "/a/wide.png"]);
  });
});

describe("fitting a picture in its box", () => {
  const box: Box = { x: 1, y: 2, w: 4, h: 3 };
  it("a wide picture fills the width and is centred down", () => {
    expect(containBox(800, 200, box)).toEqual({ x: 1, y: 3, w: 4, h: 1 });
  });
  it("a tall picture fills the height and is centred across", () => {
    expect(containBox(100, 300, box)).toEqual({ x: 2.5, y: 2, w: 1, h: 3 });
  });
  it("a picture with no size takes the box as it is", () => {
    expect(containBox(0, 300, box)).toBe(box);
    expect(containBox(100, Number.NaN, box)).toBe(box);
  });
});

describe("loading a picture for a slide", () => {
  const png = new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" });
  const serve = (blob: Blob | null) => vi.fn(async () => (blob ? { ok: true, blob: async () => blob } : { ok: false }));
  beforeEach(() => {
    vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 640, height: 480, close: vi.fn() })));
  });

  it("PNG, JPEG and GIF are embedded as they are", async () => {
    vi.stubGlobal("fetch", serve(png));
    const image = await loadSlideImage("/api/attachments/1");
    expect(image).toEqual({ data: "data:image/png;base64,iVBORw==", width: 640, height: 480 });
  });

  it("other kinds (WebP, AVIF…) are redrawn as PNG", async () => {
    vi.stubGlobal("fetch", serve(new Blob(["x"], { type: "image/webp" })));
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,REDRAWN");
    const image = await loadSlideImage("/api/attachments/2");
    expect(image).toEqual({ data: "data:image/png;base64,REDRAWN", width: 640, height: 480 });
    expect(drawImage).toHaveBeenCalledTimes(1);
  });

  it("none when the file is missing, or isn't a picture the browser can read", async () => {
    vi.stubGlobal("fetch", serve(null));
    expect(await loadSlideImage("/gone")).toBeNull();
    // A 404 page has a body too — it must not be read as the picture.
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404, blob: async () => png })));
    expect(await loadSlideImage("/gone")).toBeNull();
    vi.stubGlobal("fetch", serve(png));
    vi.stubGlobal("createImageBitmap", vi.fn(async () => Promise.reject(new Error("unsupported"))));
    expect(await loadSlideImage("/svg")).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))));
    expect(await loadSlideImage("/offline")).toBeNull();
  });

  it("none when there is no canvas to redraw it on", async () => {
    vi.stubGlobal("fetch", serve(new Blob(["x"], { type: "image/avif" })));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    expect(await loadSlideImage("/avif")).toBeNull();
  });
});
