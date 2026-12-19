import { describe, it, expect } from "vitest";

import { hasMyanmar, myanmarTextProps } from "@/lib/i18n/script";
import { slugifyFilename } from "@/lib/export/download";
import { contentDisposition } from "@/lib/mindmap/attachments";

describe("hasMyanmar", () => {
  it("detects Burmese in mixed text", () => {
    expect(hasMyanmar("ငွေကြေးမူဝါဒ Monetary policy")).toBe(true);
    expect(hasMyanmar("\uAA60 extended-A")).toBe(true);
    expect(hasMyanmar("\uA9E0 extended-B")).toBe(true);
  });
  it("is false for Latin, empty and missing text", () => {
    expect(hasMyanmar("Monetary policy")).toBe(false);
    expect(hasMyanmar("")).toBe(false);
    expect(hasMyanmar(undefined)).toBe(false);
  });
  it("gives Burmese labels lang=my and room for stacked marks", () => {
    expect(myanmarTextProps("မြန်မာ")).toEqual({ lang: "my", className: "leading-[1.6]" });
    expect(myanmarTextProps("မြန်မာ", { polygon: true }).className).toContain("py-[0.15em]");
    expect(myanmarTextProps("English")).toEqual({ lang: undefined, className: "" });
  });
});

describe("slugifyFilename", () => {
  it("keeps Burmese titles intact, including their combining marks", () => {
    expect(slugifyFilename("ငွေကြေးမူဝါဒ")).toBe("ငွေကြေးမူဝါဒ");
    expect(slugifyFilename("ငွေကြေးမူဝါဒ Monetary Policy")).toBe("ငွေကြေးမူဝါဒ-monetary-policy");
  });
  it("normalizes to NFC so the same title always gives the same name", () => {
    expect(slugifyFilename("Cafe\u0301")).toBe(slugifyFilename("Caf\u00e9"));
  });
  it("still produces the old slug for plain English titles", () => {
    expect(slugifyFilename("  My Big Plan!  ")).toBe("my-big-plan");
  });
  it("strips characters filesystems reject", () => {
    expect(slugifyFilename('a/b\\c:d*e?f"g<h>i|j')).toBe("a-b-c-d-e-f-g-h-i-j");
  });
  it("avoids Windows reserved names and empty results", () => {
    expect(slugifyFilename("CON")).toBe("con-mindmap");
    expect(slugifyFilename("???")).toBe("mindmap");
    expect(slugifyFilename("")).toBe("mindmap");
  });
});

describe("contentDisposition", () => {
  it("sends an ASCII fallback plus the exact UTF-8 name", () => {
    const header = contentDisposition("attachment", "ငွေကြေး report.pdf");
    expect(header.startsWith('attachment; filename="')).toBe(true);
    const fallback = /filename="([^"]*)"/.exec(header)![1];
    expect(/^[\x20-\x7E]*$/.test(fallback)).toBe(true);
    const star = /filename\*=UTF-8''(.+)$/.exec(header)![1];
    expect(decodeURIComponent(star)).toBe("ငွေကြေး report.pdf");
  });
  it("can't be broken out of by quotes in the name", () => {
    const header = contentDisposition("inline", 'evil".png');
    expect(/filename="([^"]*)"/.exec(header)![1]).toBe("evil_.png");
    expect(header).toContain("filename*=UTF-8''evil%22.png");
  });
});
