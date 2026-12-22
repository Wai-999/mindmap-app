import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";

const drawn = vi.hoisted(() => ({
  toPng: vi.fn(async () => "data:image/png;base64,FULL"),
  toJpeg: vi.fn(async () => "data:image/jpeg;base64,FULL"),
  toSvg: vi.fn(async () => "data:image/svg+xml,FULL"),
}));
vi.mock("html-to-image", () => drawn);

import { captureMap, type CapturePlan } from "@/lib/export/capture";
import { SKETCH_ABOVE_IDEAS, SKETCH_BELOW_ZOOM, sketchMap } from "@/lib/export/sketch";
import { captureThumbnail } from "@/lib/mindmap/capture-thumbnail";

// 2b-19: a big (or far zoomed-out) map's dashboard thumbnail is sketched on a canvas
// instead of copied element by element, which froze the editor for seconds; small maps
// and every export are still drawn in full. jsdom has no 2D canvas, so a recording one stands in.

type Op = { op: string; args: unknown[]; fill?: unknown; stroke?: unknown; alpha: number; width?: number; dash?: number[] };
let ops: Op[];
let hasContext: boolean;

class FakePath {
  d?: string;
  shape?: unknown[];
  constructor(d?: string) {
    this.d = d;
  }
  roundRect(...args: unknown[]) {
    this.shape = ["roundRect", ...args];
  }
  rect(...args: unknown[]) {
    this.shape = ["rect", ...args];
  }
  // An outline: its segments, rounded.
  private add(...seg: unknown[]) {
    (this.shape ??= []).push(seg.map((v) => (typeof v === "number" ? Math.round(v * 100) / 100 : v)));
  }
  moveTo(x: number, y: number) {
    this.add("M", x, y);
  }
  lineTo(x: number, y: number) {
    this.add("L", x, y);
  }
  closePath() {
    this.add("Z");
  }
  ellipse(...args: number[]) {
    this.add("E", ...args);
  }
}

function fakeContext() {
  const state = { fillStyle: "" as unknown, strokeStyle: "" as unknown, globalAlpha: 1, lineWidth: 1, dash: [] as number[] };
  const log = (op: string, args: unknown[]) =>
    ops.push({ op, args, fill: state.fillStyle, stroke: state.strokeStyle, alpha: state.globalAlpha, width: state.lineWidth, dash: state.dash });
  return Object.assign(state, {
    fillRect: (...a: unknown[]) => log("fillRect", a),
    setTransform: (...a: unknown[]) => log("setTransform", a),
    setLineDash: (d: number[]) => (state.dash = d),
    stroke: (p: FakePath) => log("stroke", [p.d ?? p.shape]),
    fill: (p: FakePath) => log("fill", [p.shape]),
    drawImage: (...a: unknown[]) => {
      if ((a[0] as HTMLImageElement).dataset.tainted) throw new Error("tainted");
      log("drawImage", a.slice(1));
    },
  });
}

beforeEach(() => {
  ops = [];
  hasContext = true;
  vi.stubGlobal("Path2D", FakePath);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => (hasContext ? fakeContext() : null)) as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockImplementation(function (this: HTMLCanvasElement, type?: string, q?: unknown) {
    return `data:${type};sketch,${this.width}x${this.height},q=${q}`;
  });
});
afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  drawn.toJpeg.mockClear();
  drawn.toPng.mockClear();
});

const SVG = "http://www.w3.org/2000/svg";
interface Idea {
  x: number;
  y: number;
  w: number;
  h: number;
  card?: Partial<CSSStyleDeclaration>;
  opacity?: string;
  z?: number;
  text?: string;
  img?: { complete: boolean; at: [number, number, number, number]; tainted?: boolean; broken?: boolean };
  outline?: { tag: "polygon" | "ellipse"; attrs: Record<string, string>; fill?: string; stroke?: string; width?: string };
}
interface Line {
  d: string;
  stroke?: string;
  width?: string;
  dash?: string;
  opacity?: string;
  hidden?: boolean;
}

// A viewport as React Flow draws it. `screenZoom` is the live canvas's own zoom, for
// where pictures sit on screen.
function viewport(ideas: Idea[], lines: Line[] = [], screenZoom = 0.5) {
  const vp = document.createElement("div");
  vp.className = "react-flow__viewport";
  const svg = document.createElementNS(SVG, "svg");
  for (const l of lines) {
    const g = document.createElementNS(SVG, "g");
    if (l.hidden) g.setAttribute("data-export-hide", "");
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("class", "react-flow__edge-path");
    path.setAttribute("d", l.d);
    if (l.stroke) path.style.setProperty("stroke", l.stroke);
    if (l.width) path.style.setProperty("stroke-width", l.width);
    if (l.dash) path.style.setProperty("stroke-dasharray", l.dash);
    if (l.opacity) path.style.opacity = l.opacity;
    g.appendChild(path);
    svg.appendChild(g);
  }
  vp.appendChild(svg);
  for (const i of ideas) {
    const node = document.createElement("div");
    node.className = "react-flow__node";
    node.style.transform = `translate(${i.x}px, ${i.y}px)`;
    if (i.opacity) node.style.opacity = i.opacity;
    if (i.z !== undefined) node.style.zIndex = String(i.z);
    Object.defineProperty(node, "offsetWidth", { value: i.w });
    Object.defineProperty(node, "offsetHeight", { value: i.h });
    node.getBoundingClientRect = () => ({ left: 0, top: 0, width: i.w * screenZoom, height: i.h * screenZoom }) as DOMRect;
    const card = document.createElement("div");
    Object.assign(card.style, i.card ?? {});
    card.textContent = i.text ?? "";
    if (i.outline) {
      const svg = document.createElementNS(SVG, "svg");
      svg.setAttribute("data-shape-outline", "");
      const el = document.createElementNS(SVG, i.outline.tag);
      for (const [k, v] of Object.entries(i.outline.attrs)) el.setAttribute(k, v);
      if (i.outline.fill) el.style.setProperty("fill", i.outline.fill);
      if (i.outline.stroke) el.style.setProperty("stroke", i.outline.stroke);
      if (i.outline.width) el.style.setProperty("stroke-width", i.outline.width);
      svg.appendChild(el);
      card.appendChild(svg);
    }
    if (i.img) {
      const img = document.createElement("img");
      Object.defineProperty(img, "complete", { value: i.img.complete });
      Object.defineProperty(img, "naturalWidth", { value: i.img.complete && !i.img.broken ? 100 : 0 });
      if (i.img.tainted) img.dataset.tainted = "1";
      const [left, top, width, height] = i.img.at;
      img.getBoundingClientRect = () => ({ left, top, width, height }) as DOMRect;
      card.appendChild(img);
    }
    node.appendChild(card);
    vp.appendChild(node);
  }
  document.body.appendChild(vp);
  return vp;
}
// The light copy: same shapes, its own colours.
const plan: CapturePlan = { width: 480, height: 360, x: 10, y: 20, zoom: 0.5, pixelRatio: 2, scale: 1 };
const of = (name: string) => ops.filter((o) => o.op === name);

describe("sketchMap", () => {
  it("a white picture the plan's size, then the map's own transform", () => {
    const vp = viewport([]);
    expect(sketchMap(vp, vp, plan, { format: "jpeg", quality: 0.7 })).toBe("data:image/jpeg;sketch,960x720,q=0.7");
    expect(ops[0]).toMatchObject({ op: "fillRect", args: [0, 0, 960, 720], fill: "#ffffff" });
    expect(ops[1]).toMatchObject({ op: "setTransform", args: [1, 0, 0, 1, 20, 40] });
    expect(sketchMap(vp, vp, { ...plan, pixelRatio: 1 }, { format: "png" })).toBe("data:image/png;sketch,480x360,q=undefined");
  });

  it("lines first, in the light copy's colours, widths, dashes and fades; hidden or stroke-less ones left out", () => {
    const live = viewport(
      [{ x: 0, y: 0, w: 100, h: 40 }],
      [{ d: "M0 0L10 10" }, { d: "M5 5L20 5" }, { d: "M1 1L2 2", hidden: true }, { d: "M3 3L4 4" }],
    );
    const copy = viewport(
      [{ x: 0, y: 0, w: 100, h: 40, card: { backgroundColor: "#ffffff" } }],
      [
        { d: "x", stroke: "#22c55e", width: "2" },
        { d: "x", stroke: "#6366f1", dash: "6 4", opacity: "0.3" },
        { d: "x", stroke: "#000000" },
        { d: "x", stroke: "none" },
      ],
    );
    sketchMap(live, copy, plan, { format: "jpeg" });
    const lines = of("stroke").filter((o) => typeof o.args[0] === "string");
    expect(lines.map((o) => [o.args[0], o.stroke, o.width, o.dash, o.alpha])).toEqual([
      ["M0 0L10 10", "#22c55e", 2, [], 1],
      ["M5 5L20 5", "#6366f1", 1, [6, 4], 0.3],
    ]);
    const firstIdea = ops.findIndex((o) => o.op === "fill");
    expect(ops.indexOf(lines[1])).toBeLessThan(firstIdea);
  });

  it("stacked as on the canvas: by layer, then page order; an idea sent to the back goes under the lines (3-1)", () => {
    const at = (x: number, z?: number) => ({ x, y: 0, w: 10, h: 10, z, card: { backgroundColor: "#ffffff" } });
    const ideas = [at(1, 2), at(2), at(3, -1), at(4), at(5, -3)];
    const vp = viewport(ideas, [{ d: "M0 0L9 9", stroke: "#22c55e" }]);
    sketchMap(vp, vp, plan, { format: "png" });
    const order = ops.filter((o) => o.op === "fill" || (o.op === "stroke" && typeof o.args[0] === "string"));
    expect(order.map((o) => (o.op === "stroke" ? "line" : (o.args[0] as unknown[])[1]))).toEqual([5, 3, "line", 2, 4, 1]);
  });

  it("each idea: its box where it is, in the light colours, its border; the label as a soft bar", () => {
    const live = viewport([{ x: 100, y: 50, w: 150, h: 40, card: { backgroundColor: "#1e293b" }, text: "ခရီး" }]);
    const copy = viewport([
      {
        x: 100,
        y: 50,
        w: 150,
        h: 40,
        text: "ခရီး",
        card: { backgroundColor: "#ffffff", borderTopWidth: "2px", borderTopStyle: "solid", borderTopColor: "#6366f1", borderTopLeftRadius: "12px", fontSize: "14px", color: "#0f172a" },
      },
    ]);
    sketchMap(live, copy, plan, { format: "jpeg" });
    expect(of("fill")).toMatchObject([{ args: [["roundRect", 100, 50, 150, 40, 12]], fill: "rgb(255, 255, 255)", alpha: 1 }]);
    expect(of("stroke")).toMatchObject([{ args: [["roundRect", 100, 50, 150, 40, 12]], stroke: "rgb(99, 102, 241)", width: 2 }]);
    const bar = of("fillRect")[1];
    expect(bar.args.map((n) => Math.round((n as number) * 100) / 100)).toEqual([122.5, 65.8, 105, 8.4]);
    expect(bar).toMatchObject({ fill: "rgb(15, 23, 42)" });
    expect(bar.alpha).toBeCloseTo(0.35);
  });

  it("a faded idea (focus mode, Find) stays faded; a pill's radius is capped; a bare text box gets only its bar", () => {
    const vp = viewport([
      { x: 0, y: 0, w: 150, h: 40, opacity: "0.25", card: { backgroundColor: "#fef08a", borderTopLeftRadius: "999px" } },
      { x: 0, y: 100, w: 80, h: 30, card: { backgroundColor: "transparent" } },
    ]);
    sketchMap(vp, vp, plan, { format: "jpeg" });
    expect(of("fill")).toMatchObject([{ args: [["roundRect", 0, 0, 150, 40, 20]], alpha: 0.25 }]);
    expect(of("stroke")).toEqual([]);
    const bars = of("fillRect").slice(1);
    expect(bars).toHaveLength(2);
    expect(bars[0].alpha).toBeCloseTo(0.0875);
    expect(bars[1].args[1]).toBeCloseTo(100 + (30 - 8.4) / 2);
  });

  it("square corners draw as a plain box", () => {
    const vp = viewport([{ x: 5, y: 6, w: 10, h: 10, card: { backgroundColor: "#ffffff" } }]);
    sketchMap(vp, vp, plan, { format: "jpeg" });
    expect(of("fill")[0].args).toEqual([["rect", 5, 6, 10, 10]]);
  });

  it("a loaded picture is drawn where it sits in the idea; a picture-only idea gets no bar", () => {
    // On screen at half size: the picture starts 10px (20 map px) below the idea's top.
    const vp = viewport([{ x: 300, y: 40, w: 200, h: 100, img: { complete: true, at: [0, 10, 100, 40] } }]);
    sketchMap(vp, vp, plan, { format: "jpeg" });
    expect(of("drawImage")).toMatchObject([{ args: [300, 60, 200, 80] }]);
    expect(of("fillRect")).toHaveLength(1); // the white, no bar
  });

  it("a picture still loading, or one the canvas refuses, leaves the box and its bar", () => {
    const vp = viewport([
      { x: 0, y: 0, w: 100, h: 50, img: { complete: false, at: [0, 0, 50, 25] } },
      { x: 0, y: 100, w: 100, h: 50, img: { complete: true, at: [0, 0, 50, 25], tainted: true } },
    ]);
    sketchMap(vp, vp, plan, { format: "jpeg" });
    expect(of("drawImage")).toEqual([]);
    expect(of("fillRect")).toHaveLength(3);
  });

  it("see-through written as rgba(…, 0), a zero-width border, an idea at opacity 0", () => {
    const vp = viewport([
      { x: 0, y: 0, w: 100, h: 40, card: { backgroundColor: "rgba(0, 0, 0, 0)", borderTopColor: "#6366f1", borderTopWidth: "0px" } },
      { x: 0, y: 100, w: 100, h: 40, opacity: "0", card: { backgroundColor: "#ffffff" } },
    ]);
    sketchMap(vp, vp, plan, { format: "jpeg" });
    expect(of("fill")).toMatchObject([{ args: [["rect", 0, 100, 100, 40]], alpha: 0 }]);
    expect(of("stroke")).toEqual([]);
  });

  it("a card with a picture and a label keeps its bar; a broken picture isn't drawn", () => {
    const vp = viewport([
      { x: 0, y: 0, w: 200, h: 120, text: "ဓာတ်ပုံ photo", img: { complete: true, at: [0, 0, 100, 30] } },
      { x: 0, y: 200, w: 100, h: 50, img: { complete: true, broken: true, at: [0, 0, 50, 25] } },
    ]);
    sketchMap(vp, vp, plan, { format: "jpeg" });
    expect(of("drawImage")).toHaveLength(1);
    expect(of("fillRect")).toHaveLength(3);
  });

  it("an idea's border after a dashed link is solid", () => {
    const vp = viewport(
      [{ x: 0, y: 0, w: 100, h: 40, card: { borderTopWidth: "1px", borderTopStyle: "solid", borderTopColor: "#6366f1" } }],
      [{ d: "M0 0L5 5", stroke: "#6366f1", dash: "6 4" }],
    );
    sketchMap(vp, vp, plan, { format: "jpeg" });
    const [link, border] = of("stroke");
    expect(link.dash).toEqual([6, 4]);
    expect(border.dash).toEqual([]);
  });

  it("a diamond or ellipse is drawn by its outline, stretched to the idea, in the light colours — not as a box", () => {
    const vp = viewport([
      { x: 100, y: 0, w: 200, h: 100, card: { backgroundColor: "#1e293b" }, outline: { tag: "polygon", attrs: { points: "50,3 97,50 50,97 3,50" }, fill: "#ffffff", stroke: "#e2e8f0", width: "2" } },
      { x: 40, y: 200, w: 100, h: 50, outline: { tag: "ellipse", attrs: { cx: "50", cy: "50", rx: "48.5", ry: "48.5" }, fill: "#fef08a", stroke: "none" } },
    ]);
    sketchMap(vp, vp, plan, { format: "jpeg" });
    const diamond = [["M", 200, 3], ["L", 294, 50], ["L", 200, 97], ["L", 106, 50], ["Z"]];
    const ellipse = [["E", 90, 225, 48.5, 24.25, 0, 0, 6.28]];
    expect(of("fill").map((o) => [o.args[0], o.fill])).toEqual([
      [diamond, "#ffffff"],
      [ellipse, "#fef08a"],
    ]);
    expect(of("stroke").map((o) => [o.args[0], o.stroke, o.width])).toEqual([[diamond, "#e2e8f0", 2]]);
  });

  it("an outline that can't be read — a half point, a word, under three points, a bare ellipse — falls back to the card's box", () => {
    const bad = ["50,3 97", "50,3 97,x 50,97", "50,3 97,50", ""];
    const vp = viewport([
      ...bad.map((points, i) => ({ x: 0, y: i * 100, w: 100, h: 40, card: { backgroundColor: "#ffffff" }, outline: { tag: "polygon" as const, attrs: { points }, fill: "#ffffff" } })),
      { x: 0, y: 400, w: 100, h: 40, card: { backgroundColor: "#ffffff" }, outline: { tag: "ellipse", attrs: { cx: "50" }, fill: "#ffffff" } },
    ]);
    sketchMap(vp, vp, plan, { format: "jpeg" });
    expect(of("fill").map((o) => o.args[0])).toEqual([0, 100, 200, 300, 400].map((y) => ["rect", 0, y, 100, 40]));
  });

  it("only the shape's own outline counts — an icon's polygon inside the label doesn't", () => {
    const vp = viewport([{ x: 0, y: 0, w: 100, h: 40, card: { backgroundColor: "#ffffff" } }]);
    const icon = document.createElementNS(SVG, "svg");
    icon.innerHTML = '<polygon points="0,0 10,0 5,10" />';
    vp.querySelector(".react-flow__node > div")!.appendChild(icon);
    sketchMap(vp, vp, plan, { format: "jpeg" });
    expect(of("fill").map((o) => o.args[0])).toEqual([["rect", 0, 0, 100, 40]]);
  });

  it("the label bar stays inside the card's padding — a triangle's label room is narrow", () => {
    const vp = viewport([
      { x: 0, y: 0, w: 100, h: 40, card: { paddingLeft: "30px", paddingRight: "25px" } },
      { x: 0, y: 100, w: 100, h: 40, card: { paddingLeft: "60px", paddingRight: "40px" } },
    ]);
    sketchMap(vp, vp, plan, { format: "jpeg" });
    const bars = of("fillRect").slice(1);
    expect(bars.map((o) => [o.args[0], o.args[2]])).toEqual([[30, 45]]);
  });

  it("far zoomed out, every line and border is at least a pixel of the picture wide", () => {
    // At 0.1 (one device pixel per map pixel) a pixel of the picture is 10 map pixels.
    const vp = viewport(
      [
        { x: 0, y: 0, w: 100, h: 40, card: { borderTopWidth: "2px", borderTopStyle: "solid", borderTopColor: "#e2e8f0" } },
        { x: 0, y: 100, w: 100, h: 40, outline: { tag: "polygon", attrs: { points: "50,3 97,50 50,97 3,50" }, stroke: "#e2e8f0", width: "2" } },
      ],
      [{ d: "M0 0L50 50", stroke: "#6366f1", width: "2" }, { d: "M0 0L50 60", stroke: "#6366f1", width: "30" }],
    );
    sketchMap(vp, vp, { ...plan, zoom: 0.1, pixelRatio: 1 }, { format: "jpeg" });
    expect(of("stroke").map((o) => o.width)).toEqual([10, 30, 10, 10]);
  });

  it("no 2D canvas: null", () => {
    hasContext = false;
    const vp = viewport([{ x: 0, y: 0, w: 10, h: 10 }]);
    expect(sketchMap(vp, vp, plan, { format: "jpeg" })).toBeNull();
  });
});

describe("which thumbnails are sketched", () => {
  // A whole canvas: .react-flow > viewport, with n ideas. Packed close (overlapping is
  // fine here), the map fits the card near full size; `wide` spreads two ideas apart.
  function canvasWith(n: number, wide = 0) {
    const live = document.createElement("div");
    live.className = "react-flow";
    const ideas = wide
      ? [{ x: 0, y: 0, w: 150, h: 40 }, { x: wide - 150, y: 0, w: 150, h: 40 }]
      : Array.from({ length: n }, (_, i) => ({ x: (i % 10) * 20, y: Math.floor(i / 10) * 20, w: 150, h: 40, text: `ဈေး ${i}` }));
    live.appendChild(viewport(ideas));
    document.body.appendChild(live);
  }

  it(`up to ${SKETCH_ABOVE_IDEAS} ideas, fitting the card large enough to read: drawn in full, as before`, async () => {
    canvasWith(SKETCH_ABOVE_IDEAS);
    expect(await captureThumbnail()).toBe("data:image/jpeg;base64,FULL");
    expect(drawn.toJpeg).toHaveBeenCalledTimes(1);
    expect(HTMLCanvasElement.prototype.getContext).not.toHaveBeenCalled();
  });

  it("a map so spread out it fits the card at under a quarter size: sketched, however few ideas", async () => {
    // The card leaves 400×300 for the map: 1500 wide fits at 0.267, 1700 at 0.235.
    canvasWith(2, 1500);
    expect(await captureThumbnail()).toBe("data:image/jpeg;base64,FULL");
    document.body.innerHTML = "";
    canvasWith(2, 1700);
    expect(await captureThumbnail()).toBe("data:image/jpeg;sketch,480x360,q=0.7");
    expect(drawn.toJpeg).toHaveBeenCalledTimes(1);
  });

  it("one idea more than the limit: sketched, at the card's size and quality, and the off-screen copy is gone after", async () => {
    canvasWith(SKETCH_ABOVE_IDEAS + 1);
    expect(await captureThumbnail()).toBe("data:image/jpeg;sketch,480x360,q=0.7");
    expect(drawn.toJpeg).not.toHaveBeenCalled();
    expect(document.querySelectorAll(".mm-export-light")).toHaveLength(0);
  });

  it("no 2D canvas to sketch on: drawn in full after all", async () => {
    hasContext = false;
    canvasWith(SKETCH_ABOVE_IDEAS + 1);
    expect(await captureThumbnail()).toBe("data:image/jpeg;base64,FULL");
  });

  it(`the lines are ${SKETCH_ABOVE_IDEAS} ideas and a ${SKETCH_BELOW_ZOOM} fit`, () => {
    expect([SKETCH_ABOVE_IDEAS, SKETCH_BELOW_ZOOM]).toEqual([150, 0.25]);
  });

  it("the sketch reads colours from the light-theme copy, and places from the live canvas", async () => {
    canvasWith(3);
    const live = document.querySelector<HTMLElement>(".react-flow__viewport")!;
    const quickDraw = vi.fn((_live: HTMLElement, copy: HTMLElement) => (copy.closest(".mm-export-light") ? "data:image/jpeg;quick" : null));
    expect(await captureMap({ format: "jpeg", fit: { width: 480, height: 360 }, quickDraw })).toMatchObject({ dataUrl: "data:image/jpeg;quick", width: 480, height: 360 });
    expect(quickDraw.mock.calls[0][0]).toBe(live);
    expect(quickDraw.mock.calls[0][1]).not.toBe(live);
    expect(drawn.toJpeg).not.toHaveBeenCalled();
  });

  it("exports are always drawn in full, however big the map", async () => {
    canvasWith(400);
    expect(await captureMap({ format: "png" })).toMatchObject({ dataUrl: "data:image/png;base64,FULL" });
    expect(drawn.toPng).toHaveBeenCalledTimes(1);
    expect(HTMLCanvasElement.prototype.getContext).not.toHaveBeenCalled();
  });
});
