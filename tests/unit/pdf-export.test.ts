import { describe, it, expect, afterEach, vi } from "vitest";

const pages = vi.hoisted(() => ({
  made: [] as { options: Record<string, unknown>; addImage: ReturnType<typeof vi.fn>; save: ReturnType<typeof vi.fn> }[],
}));
vi.mock("jspdf", () => ({
  jsPDF: vi.fn(function (this: unknown, options: Record<string, unknown>) {
    const pdf = { options, addImage: vi.fn(), save: vi.fn() };
    pages.made.push(pdf);
    return pdf;
  }),
}));
const capture = vi.hoisted(() => ({ captureMap: vi.fn() }));
vi.mock("@/lib/export/capture", () => capture);

import { exportMapAsPdf, PDF_MAX_SIDE_PT } from "@/lib/export/to-pdf";

afterEach(() => {
  pages.made.length = 0;
  vi.clearAllMocks();
});

const picture = (width: number, height: number) => ({ dataUrl: "data:image/png;base64,AAAA", width, height, scale: 1 });

describe("PDF export", () => {
  it("puts the map's picture on one page of its own size, compressed, and saves it", async () => {
    capture.captureMap.mockResolvedValueOnce(picture(680, 534));

    const result = await exportMapAsPdf("ငွေကြေး");

    expect(capture.captureMap).toHaveBeenCalledWith({ format: "png" });
    expect(result).toEqual(picture(680, 534));
    expect(pages.made).toHaveLength(1);
    const [pdf] = pages.made;
    expect(pdf.options).toEqual({ orientation: "landscape", unit: "pt", format: [680, 534] });
    expect(pdf.addImage).toHaveBeenCalledWith("data:image/png;base64,AAAA", "PNG", 0, 0, 680, 534, undefined, "FAST");
    expect(pdf.save).toHaveBeenCalledWith("ငွေကြေး.pdf");
  });

  it("a tall map gets a portrait page; a square one landscape", async () => {
    capture.captureMap.mockResolvedValueOnce(picture(300, 900)).mockResolvedValueOnce(picture(500, 500));
    await exportMapAsPdf("tall");
    await exportMapAsPdf("square");
    expect(pages.made.map((p) => p.options.orientation)).toEqual(["portrait", "landscape"]);
  });

  it("a map bigger than a PDF page allows is shrunk to fit, keeping its shape", async () => {
    expect(PDF_MAX_SIDE_PT).toBe(14400);
    capture.captureMap.mockResolvedValueOnce(picture(28800, 7200));
    await exportMapAsPdf("huge");
    const [pdf] = pages.made;
    expect(pdf.options.format).toEqual([14400, 3600]);
    expect(pdf.addImage).toHaveBeenCalledWith(expect.any(String), "PNG", 0, 0, 14400, 3600, undefined, "FAST");
  });

  it("a map exactly at the limit is left as it is", async () => {
    capture.captureMap.mockResolvedValueOnce(picture(14400, 100));
    await exportMapAsPdf("edge");
    expect(pages.made[0].options.format).toEqual([14400, 100]);
  });

  it("nothing to draw: no PDF, and null back so the menu can say so", async () => {
    capture.captureMap.mockResolvedValueOnce(null);
    expect(await exportMapAsPdf("empty")).toBeNull();
    expect(pages.made).toHaveLength(0);
  });
});
