import { describe, it, expect, vi, afterEach } from "vitest";

import { COLLABORATOR_COLORS, collaboratorColor, colorOf, guestNameFor, hashText, initialOf, isWideInitial } from "@/lib/liveblocks/collaborator";

// 3w-4 (C38-A): the same person in the same colour everywhere; initials a reader recognises.

describe("collaborator colours", () => {
  it("FNV-1a, as everywhere else", () => {
    expect(hashText("")).toBe(0x811c9dc5);
    expect(hashText("a")).toBe(0xe40c292c);
  });

  it("the same id, the same colour — and different people spread over all eight", () => {
    expect(collaboratorColor("cl_user_1")).toBe(collaboratorColor("cl_user_1"));
    const seen = new Set(Array.from({ length: 200 }, (_, i) => collaboratorColor(`anon:tok:guest${i}`)));
    expect([...seen].sort()).toEqual([...COLLABORATOR_COLORS].sort());
  });

  it("someone else's colour comes from their id, not the colour their tab picked", () => {
    expect(colorOf({ id: "u1", presence: { color: "#000000" } })).toBe(collaboratorColor("u1"));
    expect(colorOf({ presence: { color: "#123456" } })).toBe("#123456"); // no id: an older tab
    expect(colorOf({ presence: {} })).toBe("var(--muted-foreground)");
  });

  it("white initials stay readable on every colour (WCAG AA, 4.5:1)", () => {
    const channel = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    for (const color of COLLABORATOR_COLORS) expect(1.05 / (luminance(color) + 0.05)).toBeGreaterThanOrEqual(4.5);
  });

  it("a guest's number: 100–999, the same for the same browser", () => {
    expect(guestNameFor("abcDEF123_-x")).toBe(guestNameFor("abcDEF123_-x"));
    for (let i = 0; i < 300; i++) expect(guestNameFor(`g${i}xxxxxxx`)).toMatch(/^Guest [1-9]\d\d$/);
  });
});

describe("initialOf", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ["ကျော်ဇော", "ကျော်"], // not "က", nor the grapheme "ကျေ"
    ["ဝေယံ", "ဝေ"],
    ["ဗိုလ်ချုပ်", "ဗိုလ်"],
    ["အောင်ဆန်း", "အောင်"],
    ["ဦးဘ", "ဦး"],
    ["လှိုင်", "လှိုင်"],
    ["မြင့်မြင့်", "မြင့်"], // the dot below is stored before asat
    ["မင်္ဂလာ", "မင်္ဂ"], // a stacked consonant stays with its syllable
    ["မေတ္တာ", "မေတ္တာ"], // a stack (တ္တ) is never cut in two
    ["မောင်ဦး", "မောင်"], // a vowel letter (ဦ) starts the next syllable
    ["သင်္ချိုင်း", "သ"], // a first syllable too long for the avatar: its first letter
    ["ေက်ာ္ေဇာ္", "ေက်ာ္"], // Zawgyi order: the vowel first, and each ေ starts a syllable
    ["ဇော် Zaw", "ဇော်"],
    ["😀 Ann", "😀"],
    ["👩🏽‍💻 Dev", "👩🏽‍💻"],
    ["étienne", "É"],
    ["wai yan", "W"],
    ["  Guest 482 ", "G"],
    ["", "?"],
    ["   ", "?"],
  ])("%j → %j", (name, initial) => {
    expect(initialOf(name)).toBe(initial);
  });

  it("a Burmese syllable is set smaller; a letter, an accented letter or an emoji isn't", () => {
    for (const wide of ["ကျော်", "မြင့်", "လှိုင်"]) expect(isWideInitial(wide)).toBe(true);
    for (const narrow of ["ဝေ", "ဦး", "W", "É", "😀", "?"]) expect(isWideInitial(narrow)).toBe(false);
  });

  it("without Intl.Segmenter: a whole character, never half of one", () => {
    vi.stubGlobal("Intl", { ...Intl, Segmenter: undefined });
    expect(initialOf("😀 Ann")).toBe("😀");
    expect(initialOf("ada")).toBe("A");
  });
});
