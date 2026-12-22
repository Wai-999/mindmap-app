import { describe, it, expect, afterEach, beforeAll, beforeEach, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ReactFlow, ReactFlowProvider, useReactFlow, type ReactFlowInstance } from "@xyflow/react";

const drawn = vi.hoisted(() => ({
  toPng: vi.fn<(el: HTMLElement, options?: object) => Promise<string>>(async () => "data:image/png;base64,AAAA"),
  toJpeg: vi.fn<(el: HTMLElement, options?: object) => Promise<string>>(async () => "data:image/jpeg;base64,AAAA"),
  toSvg: vi.fn<(el: HTMLElement, options?: object) => Promise<string>>(async () => "data:image/svg+xml;charset=utf-8,%3Csvg%3E"),
}));
vi.mock("html-to-image", () => drawn);
const toasts = vi.hoisted(() => ({ promise: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), toasts) }));

import {
  captureMap,
  contentBounds,
  EXPORT_LIGHT_CLASS,
  EXPORT_PADDING,
  FIT_PADDING,
  IMAGE_WAIT_MS,
  imagesLoaded,
  keepInExport,
  MAX_CANVAS_PIXELS,
  MAX_CANVAS_SIDE,
  parseTranslate,
  planCapture,
  unionRects,
} from "@/lib/export/capture";
import { downloadBlob, downloadDataUrl, REVOKE_DELAY_MS } from "@/lib/export/download";
import { captureThumbnail, THUMBNAIL_SIZE } from "@/lib/mindmap/capture-thumbnail";
import { ExportMenu, exportedMessage } from "@/components/editor/export/export-menu";
import { CollapseToggle, InfoButton } from "@/components/editor/nodes/node-chrome";
import { MindmapNode } from "@/components/editor/nodes/mindmap-node";
import { useEditorStore } from "@/store/editor-store";
import type { MindmapNode as Idea } from "@/types/mindmap";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  document.documentElement.classList.remove("dark");
  vi.clearAllMocks();
});

// A canvas as React Flow draws it: .react-flow > .react-flow__viewport > ideas, lines.
function fakeCanvas(ideas: { x: number; y: number; w: number; h: number }[], lines: { x: number; y: number; width: number; height: number }[] = []) {
  const live = document.createElement("div");
  live.className = "react-flow";
  const viewport = document.createElement("div");
  viewport.className = "react-flow__viewport";
  viewport.style.transform = "translate(5px, 6px) scale(1.5)";
  for (const { x, y, w, h } of ideas) {
    const el = document.createElement("div");
    el.className = "react-flow__node";
    el.style.transform = `translate(${x}px,${y}px)`;
    Object.defineProperty(el, "offsetWidth", { value: w });
    Object.defineProperty(el, "offsetHeight", { value: h });
    viewport.appendChild(el);
  }
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const box of lines) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("class", "react-flow__edge-path");
    Object.assign(path, { getBBox: () => box });
    svg.appendChild(path);
  }
  viewport.appendChild(svg);
  live.appendChild(viewport);
  document.body.appendChild(live);
  return { live, viewport };
}

describe("reading where things are", () => {
  it("reads React Flow's translate, and nothing else", () => {
    expect(parseTranslate("translate(10px,20px)")).toEqual({ x: 10, y: 20 });
    expect(parseTranslate("translate(-5.5px, 3e2px)")).toEqual({ x: -5.5, y: 300 });
    expect(parseTranslate("scale(2)")).toBeNull();
    expect(parseTranslate("")).toBeNull();
  });

  it("joins boxes into the one box around them all", () => {
    expect(unionRects([])).toBeNull();
    expect(
      unionRects([
        { x: 0, y: 10, width: 100, height: 20 },
        { x: -50, y: 40, width: 30, height: 30 },
      ]),
    ).toEqual({ x: -50, y: 10, width: 150, height: 60 });
  });

  it("measures every idea and every line — a link can bow out past its ideas", () => {
    const { viewport } = fakeCanvas(
      [
        { x: 0, y: 0, w: 120, h: 40 },
        { x: 300, y: 200, w: 100, h: 50 },
      ],
      [{ x: 50, y: -80, width: 200, height: 100 }],
    );
    expect(contentBounds(viewport)).toEqual({ x: 0, y: -80, width: 400, height: 330 });
  });

  it("skips a line with no box, and an idea with no position", () => {
    const { viewport } = fakeCanvas([{ x: 10, y: 10, w: 10, h: 10 }], [{ x: 0, y: 0, width: 0, height: 0 }]);
    const unplaced = document.createElement("div");
    unplaced.className = "react-flow__node";
    viewport.appendChild(unplaced);
    const broken = document.createElementNS("http://www.w3.org/2000/svg", "path");
    broken.setAttribute("class", "react-flow__edge-path");
    Object.assign(broken, {
      getBBox: () => {
        throw new Error("not laid out");
      },
    });
    viewport.querySelector("svg")!.appendChild(broken);
    expect(contentBounds(viewport)).toEqual({ x: 10, y: 10, width: 10, height: 10 });
  });

  it("a perfectly straight line has no height (or width) but still counts", () => {
    const { viewport } = fakeCanvas(
      [{ x: 0, y: 0, w: 100, h: 40 }],
      [
        { x: 100, y: 20, width: 500, height: 0 },
        { x: 50, y: 40, width: 0, height: 300 },
      ],
    );
    expect(contentBounds(viewport)).toEqual({ x: 0, y: 0, width: 600, height: 340 });
  });

  it("an empty canvas has nothing to measure", () => {
    expect(contentBounds(fakeCanvas([]).viewport)).toBeNull();
  });
});

describe("sizing the picture", () => {
  it("at its own size: the content plus padding, sharp at 2×", () => {
    const plan = planCapture({ x: -100, y: 50, width: 400, height: 200 }, { format: "png" });
    expect(EXPORT_PADDING).toBe(40);
    expect(plan).toEqual({ width: 480, height: 280, x: 140, y: -10, zoom: 1, pixelRatio: 2, scale: 1 });
  });

  it("a big map is first saved less sharp, still at its own size", () => {
    const plan = planCapture({ x: 0, y: 0, width: 10000, height: 2000 }, { format: "png" });
    expect(plan.zoom).toBe(1);
    expect(plan.scale).toBe(1);
    expect(plan.pixelRatio).toBeGreaterThan(1);
    expect(plan.pixelRatio).toBeLessThan(2);
    expect(plan.width * plan.height * plan.pixelRatio ** 2).toBeLessThanOrEqual(MAX_CANVAS_PIXELS * 1.001);
  });

  it("a huge map is drawn smaller, and says how much", () => {
    const bounds = { x: -500, y: 100, width: 20000, height: 10000 };
    const plan = planCapture(bounds, { format: "jpeg" });
    expect(plan.pixelRatio).toBe(1);
    expect(plan.zoom).toBeLessThan(1);
    expect(plan.scale).toBe(plan.zoom);
    expect(plan.width).toBeLessThanOrEqual(MAX_CANVAS_SIDE);
    expect(plan.width * plan.height).toBeLessThanOrEqual(MAX_CANVAS_PIXELS * 1.001);
    expect(plan.x).toBeCloseTo((EXPORT_PADDING - bounds.x) * plan.zoom);
    expect(plan.y).toBeCloseTo((EXPORT_PADDING - bounds.y) * plan.zoom);
    expect(plan.width).toBe(Math.ceil((bounds.width + 2 * EXPORT_PADDING) * plan.zoom));
  });

  it("the limits are the browsers' own: 16384 a side, 36 million pixels", () => {
    expect([MAX_CANVAS_SIDE, MAX_CANVAS_PIXELS]).toEqual([16384, 36_000_000]);
    // Exactly 16384 wide at 1× still fits, at full size.
    const side = planCapture({ x: 0, y: 0, width: 16384 - 80, height: 20 }, { format: "png" });
    expect(side).toMatchObject({ width: 16384, zoom: 1, scale: 1, pixelRatio: 1 });
    // Exactly 6000 × 6000 at 1× still fits, at full size.
    const area = planCapture({ x: 0, y: 0, width: 6000 - 80, height: 6000 - 80 }, { format: "png" });
    expect(area).toMatchObject({ width: 6000, height: 6000, zoom: 1, scale: 1, pixelRatio: 1 });
  });

  it("one very long side is limited too", () => {
    const plan = planCapture({ x: 0, y: 0, width: 40000, height: 100 }, { format: "png" });
    expect(plan.width).toBeLessThanOrEqual(MAX_CANVAS_SIDE);
    expect(plan.scale).toBeLessThan(1);
  });

  it("SVG has no canvas, so it is never shrunk", () => {
    const plan = planCapture({ x: 0, y: 0, width: 20000, height: 10000 }, { format: "svg" });
    expect(plan).toMatchObject({ zoom: 1, scale: 1, pixelRatio: 2, width: 20080, height: 10080 });
  });

  it("a thumbnail fits the whole map in its box, centred, never enlarged", () => {
    const small = planCapture({ x: 100, y: 100, width: 100, height: 50 }, { format: "jpeg", fit: THUMBNAIL_SIZE });
    expect(small).toMatchObject({ width: 480, height: 360, zoom: 1, pixelRatio: 1, scale: 1 });
    expect(small.x + 150 * small.zoom).toBeCloseTo(240);
    expect(small.y + 125 * small.zoom).toBeCloseTo(180);
    const big = planCapture({ x: 0, y: 0, width: 4000, height: 1000 }, { format: "jpeg", fit: THUMBNAIL_SIZE });
    expect(big.x + 2000 * big.zoom).toBeCloseTo(240);
    // Room around it: the box is 1.2× the content — 40px a side of the 480.
    expect(FIT_PADDING).toBe(0.2);
    expect(4000 * big.zoom).toBeCloseTo(400);
    expect(big.x).toBeCloseTo(40);
    const tall = planCapture({ x: 0, y: 0, width: 100, height: 3000 }, { format: "jpeg", fit: THUMBNAIL_SIZE });
    expect(3000 * tall.zoom).toBeCloseTo(300);
    expect(tall.y).toBeCloseTo(30);
  });

  it("a fitted picture is never shrunk past 1:50, however big the map", () => {
    const huge = planCapture({ x: 0, y: 0, width: 400000, height: 1000 }, { format: "jpeg", fit: THUMBNAIL_SIZE });
    expect(huge.zoom).toBe(0.02);
  });
});

describe("what a picture leaves out", () => {
  it("chrome marked data-export-hide, resize corners, the selection box and the drop ring", () => {
    const el = (html: string) => {
      const box = document.createElement("div");
      box.innerHTML = html;
      return box.firstElementChild!;
    };
    expect(keepInExport(el("<button data-export-hide></button>"))).toBe(false);
    expect(keepInExport(el('<div class="react-flow__resize-control"></div>'))).toBe(false);
    expect(keepInExport(el('<div class="react-flow__nodesselection"></div>'))).toBe(false);
    expect(keepInExport(el("<div data-drop-ring></div>"))).toBe(false);
    expect(keepInExport(el('<div class="react-flow__node"></div>'))).toBe(true);
    expect(keepInExport(document.createTextNode("label"))).toBe(true);
  });

  it("node chrome: the + and (i) buttons are marked, a folded knot's count is not", () => {
    render(
      <div>
        <CollapseToggle side="right" collapsed hiddenCount={3} onToggle={() => {}} />
        <CollapseToggle side="left" collapsed={false} hiddenCount={0} onToggle={() => {}} />
        <InfoButton visible atBottom={false} onOpen={() => {}} />
      </div>,
    );
    expect(screen.getByRole("button", { name: "Expand branch" }).hasAttribute("data-export-hide")).toBe(false);
    expect(screen.getByRole("button", { name: "Collapse branch" }).hasAttribute("data-export-hide")).toBe(true);
    expect(screen.getByRole("button", { name: "Open details" }).hasAttribute("data-export-hide")).toBe(true);
  });
});

describe("waiting for pictures", () => {
  function picture(complete: boolean) {
    const img = document.createElement("img");
    Object.defineProperty(img, "complete", { value: complete });
    return img;
  }
  function holding(...imgs: HTMLImageElement[]) {
    const root = document.createElement("div");
    root.append(...imgs);
    return root;
  }
  async function settled(promise: Promise<void>) {
    let done = false;
    void promise.then(() => (done = true));
    await new Promise((r) => setTimeout(r, 0));
    return done;
  }

  it("goes on at once when every picture has loaded (or there are none)", async () => {
    expect(await settled(imagesLoaded(holding()))).toBe(true);
    expect(await settled(imagesLoaded(holding(picture(true), picture(true))))).toBe(true);
  });

  it("waits until each unloaded picture loads or fails", async () => {
    const a = picture(false);
    const b = picture(false);
    const waiting = imagesLoaded(holding(a, picture(true), b));
    expect(await settled(waiting)).toBe(false);
    a.dispatchEvent(new Event("load"));
    expect(await settled(waiting)).toBe(false);
    b.dispatchEvent(new Event("error"));
    expect(await settled(waiting)).toBe(true);
  });

  it("stops waiting after a while, so one stuck picture never blocks an export", async () => {
    vi.useFakeTimers();
    try {
      let done = false;
      void imagesLoaded(holding(picture(false))).then(() => (done = true));
      await vi.advanceTimersByTimeAsync(IMAGE_WAIT_MS - 1);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(done).toBe(true);
      expect(IMAGE_WAIT_MS).toBe(5000);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("clears its timer once the pictures load", async () => {
    vi.useFakeTimers();
    try {
      const img = picture(false);
      const waiting = imagesLoaded(holding(img));
      expect(vi.getTimerCount()).toBe(1);
      img.dispatchEvent(new Event("load"));
      await waiting;
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("taking the picture", () => {
  it("draws an off-screen light copy, framed to the content, and never touches the live canvas", async () => {
    document.documentElement.classList.add("dark");
    const { live, viewport } = fakeCanvas([
      { x: 0, y: 0, w: 100, h: 40 },
      { x: 200, y: 100, w: 100, h: 40 },
    ]);
    live.classList.add("dark");
    live.id = "canvas";
    let inDocument = false;
    let stageParent: Element | null = null;
    drawn.toPng.mockImplementationOnce(async (el: HTMLElement) => {
      inDocument = document.body.contains(el);
      stageParent = el.parentElement!.parentElement;
      return "data:image/png;base64,AAAA";
    });

    const picture = await captureMap({ format: "png" });

    expect(picture).toEqual({ dataUrl: "data:image/png;base64,AAAA", width: 380, height: 220, scale: 1 });
    const [frame, options] = drawn.toPng.mock.calls[0] as unknown as [HTMLElement, Record<string, unknown>];
    // The frame of a copy is drawn: a light `.react-flow` the picture's size…
    expect(inDocument).toBe(true);
    expect(frame).not.toBe(live);
    expect(frame.classList.contains("react-flow")).toBe(true);
    expect(frame.classList.contains(EXPORT_LIGHT_CLASS)).toBe(true);
    expect(frame.classList.contains("dark")).toBe(false);
    expect(frame.hasAttribute("id")).toBe(false); // no second #canvas on the page
    expect(frame.style.width).toBe("380px");
    expect(frame.style.height).toBe("220px");
    // …never moved itself (html-to-image would copy the move into the drawing)…
    expect(frame.style.position).toBe("");
    expect(frame.style.left).toBe("");
    expect(frame.style.transform).toBe("");
    // …held off-screen, hidden and inert, by a wrapper that is not drawn.
    const stage = frame.parentElement!;
    expect(stageParent).toBe(document.body);
    expect(stage.style.position).toBe("fixed");
    expect(stage.style.left).toBe("-480px");
    expect(stage.style.pointerEvents).toBe("none");
    expect(stage.getAttribute("aria-hidden")).toBe("true");
    expect(stage.inert).toBe(true);
    // Inside, a copy of the viewport moved to show the whole map.
    const copy = frame.querySelector<HTMLElement>(".react-flow__viewport")!;
    expect(copy).not.toBe(viewport);
    expect(copy.querySelectorAll(".react-flow__node")).toHaveLength(2);
    expect(copy.style.transform).toBe("translate(40px, 40px) scale(1)");
    expect(options).toEqual({
      width: 380,
      height: 220,
      pixelRatio: 2,
      quality: undefined,
      backgroundColor: "#ffffff",
      filter: keepInExport,
    });
    // The copy is gone, and the live canvas is exactly as it was.
    expect(document.querySelectorAll(".react-flow")).toHaveLength(1);
    expect(document.querySelector(`.${EXPORT_LIGHT_CLASS}`)).toBeNull();
    expect(viewport.style.transform).toBe("translate(5px, 6px) scale(1.5)");
    expect(live.className).toBe("react-flow dark");
    expect(live.id).toBe("canvas");
  });

  it("removes the copy even when drawing fails", async () => {
    fakeCanvas([{ x: 0, y: 0, w: 10, h: 10 }]);
    drawn.toSvg.mockRejectedValueOnce(new Error("tainted"));
    await expect(captureMap({ format: "svg" })).rejects.toThrow("tainted");
    expect(document.querySelector(`.${EXPORT_LIGHT_CLASS}`)).toBeNull();
  });

  it("waits for the copy's pictures to load before drawing — a picture drawn too soon comes out empty", async () => {
    const { viewport } = fakeCanvas([{ x: 0, y: 0, w: 10, h: 10 }]);
    viewport.appendChild(Object.assign(document.createElement("img"), { alt: "chart" }));
    const loaded = vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(false);
    try {
      const picture = captureMap({ format: "png" });
      await new Promise((r) => setTimeout(r, 0));
      expect(drawn.toPng).not.toHaveBeenCalled();
      const copied = document.querySelector<HTMLImageElement>(`.${EXPORT_LIGHT_CLASS} img`)!;
      expect(copied).not.toBeNull();
      copied.dispatchEvent(new Event("load"));
      await picture;
      expect(drawn.toPng).toHaveBeenCalledTimes(1);
    } finally {
      loaded.mockRestore();
    }
  });

  it("each format draws with its own function; JPEG takes a quality", async () => {
    fakeCanvas([{ x: 0, y: 0, w: 10, h: 10 }]);
    await captureMap({ format: "svg" });
    await captureMap({ format: "jpeg", quality: 0.7 });
    expect(drawn.toSvg).toHaveBeenCalledTimes(1);
    expect(drawn.toJpeg).toHaveBeenCalledTimes(1);
    expect(drawn.toPng).not.toHaveBeenCalled();
    expect(drawn.toJpeg.mock.calls[0]).toMatchObject([expect.anything(), { quality: 0.7 }]);
  });

  it("nothing to draw: no canvas (outline view), or an empty one", async () => {
    expect(await captureMap({ format: "png" })).toBeNull();
    const bare = document.createElement("div");
    bare.className = "react-flow"; // mounting, no viewport yet
    document.body.appendChild(bare);
    expect(await captureMap({ format: "png" })).toBeNull();
    bare.remove();
    fakeCanvas([]);
    expect(await captureMap({ format: "png" })).toBeNull();
    expect(drawn.toPng).not.toHaveBeenCalled();
  });
});

describe("shapes drawn by SVG keep their paint", () => {
  // html-to-image copies an <svg> whole without restyling inside it, so paint from a
  // class (fill-card) or a variable came out SVG's default: a solid black diamond.
  it("each SVG element's computed paint is written onto it before drawing; the page's own canvas is untouched", async () => {
    const sheet = document.createElement("style");
    sheet.textContent =
      ".fill-card { fill: #ffffff; fill-opacity: 0.9; } .soft { stroke: #e2e8f0; stroke-width: 2px; stroke-dasharray: 4 2; stroke-opacity: 0.8; stroke-linecap: round; stroke-linejoin: bevel; opacity: 0.5; }";
    document.head.appendChild(sheet);
    const { viewport } = fakeCanvas([{ x: 0, y: 0, w: 200, h: 100 }]);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.innerHTML = '<polygon class="fill-card soft" points="50,3 97,50 50,97 3,50" /><g><ellipse class="fill-card" cx="50" cy="50" rx="40" ry="40" /></g>';
    viewport.querySelector(".react-flow__node")!.appendChild(svg);
    try {
      await captureMap({ format: "png" });
      const drawnFrame = drawn.toPng.mock.calls[0][0];
      const polygon = drawnFrame.querySelector("polygon")!;
      const paint = ["fill", "fill-opacity", "stroke", "stroke-width", "stroke-dasharray", "stroke-opacity", "stroke-linecap", "stroke-linejoin", "opacity"];
      expect(paint.map((name) => polygon.style.getPropertyValue(name))).toEqual(["#ffffff", "0.9", "#e2e8f0", "2px", "4 2", "0.8", "round", "bevel", "0.5"]);
      expect(drawnFrame.querySelector("ellipse")!.style.fill).toBe("#ffffff");
      expect(svg.querySelector("polygon")!.getAttribute("style")).toBeNull();
    } finally {
      sheet.remove();
    }
  });

  it("a sketched thumbnail skips that work: nothing is restyled", async () => {
    const sheet = document.createElement("style");
    sheet.textContent = ".fill-card { fill: #ffffff; }";
    document.head.appendChild(sheet);
    const { viewport } = fakeCanvas([{ x: 0, y: 0, w: 200, h: 100 }]);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.innerHTML = '<polygon class="fill-card" points="50,3 97,50 50,97 3,50" />';
    viewport.querySelector(".react-flow__node")!.appendChild(svg);
    let copied: Element | null = null;
    try {
      await captureMap({ format: "jpeg", fit: { width: 480, height: 360 }, quickDraw: (_live, copy) => ((copied = copy), "data:image/jpeg;quick") });
      expect(copied!.querySelector("polygon")!.getAttribute("style")).toBeNull();
    } finally {
      sheet.remove();
    }
  });
});

describe("dashboard thumbnails", () => {
  it("the whole map fitted into the 4:3 card, as a light JPEG", async () => {
    fakeCanvas([{ x: 0, y: 0, w: 2000, h: 300 }]);
    expect(await captureThumbnail()).toBe("data:image/jpeg;base64,AAAA");
    expect(drawn.toJpeg.mock.calls[0]).toMatchObject([expect.anything(), { width: 480, height: 360, quality: 0.7, pixelRatio: 1 }]);
    expect(THUMBNAIL_SIZE).toEqual({ width: 480, height: 360 });
  });

  it("none when too big to store, when drawing fails, or with nothing to draw", async () => {
    expect(await captureThumbnail()).toBeNull();
    fakeCanvas([{ x: 0, y: 0, w: 10, h: 10 }]);
    drawn.toJpeg.mockResolvedValueOnce(`data:image/jpeg;base64,${"A".repeat(150_000)}`);
    expect(await captureThumbnail()).toBeNull();
    drawn.toJpeg.mockRejectedValueOnce(new Error("boom"));
    expect(await captureThumbnail()).toBeNull();
  });
});

describe("saving the file", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Object.assign(URL, { createObjectURL: vi.fn<(blob: Blob) => string>(() => "blob:mm/1"), revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("keeps the file's address alive long enough for the browser to read it", () => {
    downloadBlob("m.pptx", new Blob(["x"]));
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(REVOKE_DELAY_MS - 1);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:mm/1");
    expect(REVOKE_DELAY_MS).toBe(40_000);
  });

  it("a picture is saved through a Blob of its own type, not a long data: link", async () => {
    vi.useRealTimers();
    await downloadDataUrl("m.png", "data:image/png;base64,iVBORw0KGgo=");
    const blob = (URL.createObjectURL as ReturnType<typeof vi.fn>).mock.calls[0][0] as Blob;
    expect(blob.type).toBe("image/png");
    expect(blob.size).toBe(8);
  });
});

describe("the Export menu", () => {
  const idea = (id: string, x: number): Idea => ({ id, type: "mindmapNode", position: { x, y: 0 }, data: { label: id } });
  const nodeTypes = { mindmapNode: MindmapNode };
  let instance: ReactFlowInstance | null = null;
  function Grab() {
    instance = useReactFlow();
    return null;
  }

  beforeEach(() => {
    Object.assign(URL, { createObjectURL: vi.fn<(blob: Blob) => string>(() => "blob:mm/1"), revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const nodes = [idea("a", 0), idea("b", 300)];
    useEditorStore.getState().loadMindmap({ id: "m", title: "ပုံ Map", nodes, edges: [], updatedAt: "2026-01-01T00:00:00.000Z" });
  });
  afterEach(() => vi.restoreAllMocks());

  function renderEditor() {
    const { nodes, edges } = useEditorStore.getState();
    return render(
      <ReactFlowProvider>
        <div style={{ width: 800, height: 600 }}>
          <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} />
        </div>
        <Grab />
        <ExportMenu endpoint="/api/mindmaps/m" />
      </ReactFlowProvider>,
    );
  }
  function choose(name: string) {
    act(() => {
      fireEvent.keyDown(screen.getByRole("button", { name: "Export" }), { key: "Enter" });
    });
    fireEvent.click(screen.getByRole("menuitem", { name }));
  }

  it("saving a PNG never moves the view: no fitView, setViewport or setCenter on the live canvas", async () => {
    renderEditor();
    const moves = (["fitView", "setViewport", "setCenter", "zoomTo", "fitBounds"] as const).map((m) => vi.spyOn(instance!, m));
    const viewport = document.querySelector<HTMLElement>(".react-flow__viewport")!;
    const before = viewport.style.transform;

    choose("Export as PNG");
    await waitFor(() => expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled());

    for (const move of moves) expect(move).not.toHaveBeenCalled();
    expect(viewport.style.transform).toBe(before);
    expect(drawn.toPng).toHaveBeenCalledTimes(1);
    expect(drawn.toPng.mock.calls[0][0]).not.toBe(viewport);
  });

  it("says it is saving, then that it saved — or plainly that it couldn't", async () => {
    renderEditor();
    choose("Export as SVG");
    expect(toasts.promise).toHaveBeenCalledTimes(1);
    const [task, messages] = toasts.promise.mock.calls[0] as unknown as [Promise<unknown>, Record<string, (v?: unknown) => string>];
    expect(messages.loading).toBe("Saving SVG…");
    const result = await task;
    expect(messages.success(result)).toBe("SVG saved");

    drawn.toPng.mockRejectedValueOnce(new Error("canvas too big"));
    choose("Export as PDF");
    const [failing, failMessages] = toasts.promise.mock.calls[1] as unknown as [Promise<unknown>, Record<string, (v?: unknown) => string>];
    const error = await failing.catch((e: unknown) => e);
    expect(failMessages.error(error)).toBe("Couldn't save the PDF. Please try again.");
  });

  it("the web page carries the map's picture, drawn the same off-screen way", async () => {
    drawn.toSvg.mockResolvedValueOnce("data:image/svg+xml;charset=utf-8,%3Csvg%20id%3D%22map%22%3E");
    renderEditor();
    choose("Export as web page (.html)");
    await waitFor(() => expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled());
    const saved = (URL.createObjectURL as ReturnType<typeof vi.fn>).mock.calls[0][0] as Blob;
    const page = await new Promise<string>((resolve) => {
      const reader = new FileReader(); // jsdom's Blob has no text()
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(saved);
    });
    expect(page).toContain('src="data:image/svg+xml;charset=utf-8,%3Csvg%20id%3D%22map%22%3E"');
    expect(page).toContain("ပုံ Map");
  });

  it("with nothing to draw it says so, instead of saving an empty file", async () => {
    useEditorStore.getState().loadMindmap({ id: "m", title: "t", nodes: [], edges: [], updatedAt: "2026-01-01T00:00:00.000Z" });
    renderEditor();
    choose("Export as PNG");
    const [task, messages] = toasts.promise.mock.calls[0] as unknown as [Promise<unknown>, Record<string, (v?: unknown) => string>];
    const error = await task.catch((e: unknown) => e);
    expect(messages.error(error)).toBe("Nothing to draw yet — add an idea, or switch from the outline to the map");
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  });

  it("a map saved smaller says by how much", () => {
    const at = (scale: number) => exportedMessage("PNG", { dataUrl: "", width: 1, height: 1, scale });
    expect(at(0.426)).toBe("PNG saved at 42% size — the map is too big to save at full size");
    expect(at(0.9)).toBe("PNG saved at 90% size — the map is too big to save at full size");
    // Rounded down, never up to a "100% size" that was too big; never "0%".
    expect(at(0.996)).toBe("PNG saved at 99% size — the map is too big to save at full size");
    expect(at(0.001)).toBe("PNG saved at 1% size — the map is too big to save at full size");
    expect(exportedMessage("PNG", { dataUrl: "", width: 1, height: 1, scale: 1 })).toBe("PNG saved");
    expect(exportedMessage("Word document", undefined)).toBe("Word document saved");
  });
});
