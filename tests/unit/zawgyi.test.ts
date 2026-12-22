import { describe, it, expect, vi, afterEach } from "vitest";
import { ZawgyiDetector } from "myanmar-tools";

import {
  convertZawgyiTexts,
  loadZawgyiTools,
  withBase64Buffer,
  zawgyiTextToUnicode,
  zawgyiToUnicode,
  ZAWGYI_THRESHOLD,
  ZAWGYI_THRESHOLD_ONE_WORD,
  type ZawgyiTools,
} from "@/lib/zawgyi";

// 3z: Zawgyi in, Unicode out — and Unicode never touched (the converter would break it).
const ZG_SENTENCE = "ေက်ာ္ေဇာ္ ခရီးသြားမယ္"; // "Kyaw Zaw is going on a trip", in Zawgyi
const UNI_SENTENCE = "ကျော်ဇော် ခရီးသွားမယ်"; // the same, in Unicode
const ZG_BEACH = "ကမ္းေျခ";
const UNI_BEACH = "ကမ်းခြေ";

describe("with Google's real detector and converter", () => {
  it("Zawgyi becomes Unicode", async () => {
    expect(await zawgyiToUnicode([ZG_SENTENCE])).toEqual([UNI_SENTENCE]);
    expect(await zawgyiToUnicode(["မဂၤလာပါ"])).toEqual(["မင်္ဂလာပါ"]); // one word, 0.99998
  });

  it("Unicode is left exactly as it is (converting it would give ကြျောဇျော…)", async () => {
    expect(await zawgyiToUnicode([UNI_SENTENCE, "ကျော်ဇော Kyaw", UNI_BEACH])).toEqual([null, null, null]);
  });

  it("an outline is judged together; English lines and a Unicode line in it are left alone", async () => {
    const lines = [ZG_SENTENCE, "Packing list", ZG_BEACH, UNI_BEACH];
    expect(await zawgyiToUnicode(lines)).toEqual([UNI_SENTENCE, null, UNI_BEACH, null]);
  });

  it("no Burmese at all: nothing loaded, nothing converted", async () => {
    expect(await zawgyiToUnicode(["Hello", "", "Trip 2027"])).toEqual([null, null, null]);
  });

  it("one text, line by line: null when nothing changes", async () => {
    expect(await zawgyiTextToUnicode(`${ZG_SENTENCE}\nBeach: ${ZG_BEACH}`)).toBe(`${UNI_SENTENCE}\nBeach: ${UNI_BEACH}`);
    expect(await zawgyiTextToUnicode(`${UNI_SENTENCE}\n${UNI_BEACH}`)).toBeNull();
    expect(await zawgyiTextToUnicode("Just English")).toBeNull();
  });

  it("a Unicode word on a line with Zawgyi ones is left as it is", async () => {
    expect(await zawgyiToUnicode([`ခရီးစဉ် ${ZG_SENTENCE} ${ZG_BEACH}`])).toEqual([`ခရီးစဉ် ${UNI_SENTENCE} ${UNI_BEACH}`]);
  });

  it("spaces, tabs and line breaks between words come through as they were", async () => {
    expect(await zawgyiTextToUnicode(`${ZG_BEACH}\t ${ZG_SENTENCE}  `)).toBe(`${UNI_BEACH}\t ${UNI_SENTENCE}  `);
  });

  it("a word that reads the same in both encodings: unchanged", async () => {
    expect(await zawgyiToUnicode(["ဘုရား"])).toEqual([null]);
  });
});

describe("how sure it has to be", () => {
  const fake = (scores: Record<string, number>): ZawgyiTools => ({
    probability: (text) => scores[text] ?? 0.5,
    toUnicode: (text) => `U(${text})`,
  });

  it("one Burmese word: nearly certain (0.999)", () => {
    expect(ZAWGYI_THRESHOLD_ONE_WORD).toBe(0.999);
    expect(convertZawgyiTexts(["ေစ်း"], fake({ "ေစ်း": 0.992 }))).toEqual([null]);
    expect(convertZawgyiTexts(["ေစ်း"], fake({ "ေစ်း": 0.9995 }))).toEqual(["U(ေစ်း)"]);
  });

  it("two words or more: 0.95, Google's own line", () => {
    expect(ZAWGYI_THRESHOLD).toBe(0.95);
    const two = "ေစ်း ကမ္းေျခ";
    expect(convertZawgyiTexts([two], fake({ [two]: 0.96 }))).toEqual(["U(ေစ်း) U(ကမ္းေျခ)"]);
    expect(convertZawgyiTexts([two], fake({ [two]: 0.95 }))).toEqual([null]);
  });

  it("judged Zawgyi but reading the same once converted: null, so nothing claims a conversion", () => {
    const same: ZawgyiTools = { probability: () => 0.99, toUnicode: (text) => text };
    expect(convertZawgyiTexts(["ဘုရား ဘုရား", "Hotel"], same)).toEqual([null, null]);
  });

  it("words are counted across the lines judged together", () => {
    const tools = fake({ "ေစ်း\nကမ္းေျခ": 0.96, "ေစ်း": 0.5, "ကမ္းေျခ": 0.5 });
    expect(convertZawgyiTexts(["ေစ်း", "ကမ္းေျခ"], tools)).toEqual(["U(ေစ်း)", "U(ကမ္းေျခ)"]);
  });

  it("a line that is itself clearly Unicode (below 0.05) is skipped", () => {
    const tools = fake({ "a ေစ်း\nb ကမ်းခြေ": 0.99, "a ေစ်း": 0.99, "b ကမ်းခြေ": 0.049, "ေစ်း": 0.99 });
    expect(convertZawgyiTexts(["a ေစ်း", "b ကမ်းခြေ"], tools)).toEqual(["a U(ေစ်း)", null]);
  });

  it("then word by word: a word that is itself clearly Unicode (below 0.05) is skipped", () => {
    const line = "ေစ်း ကမ်းခြေ ကမ္းေျခ";
    const tools = fake({ [line]: 0.99, "ေစ်း": 0.05, "ကမ်းခြေ": 0.049, "ကမ္းေျခ": 1 });
    expect(convertZawgyiTexts([line], tools)).toEqual(["U(ေစ်း) ကမ်းခြေ U(ကမ္းေျခ)"]);
  });
});

describe("in a browser (no Buffer)", () => {
  const scope = globalThis as { Buffer?: unknown };
  const realBuffer = scope.Buffer;
  afterEach(() => {
    scope.Buffer = realBuffer;
  });

  it("lends a base64 decoder for that moment only — gone after, even when it throws", () => {
    delete scope.Buffer;
    const bytes = withBase64Buffer(() => Array.from(new (scope.Buffer as new (s: string) => Uint8Array)("AQL/")));
    expect(bytes).toEqual([1, 2, 255]);
    expect(scope.Buffer).toBeUndefined();
    expect(() =>
      withBase64Buffer(() => {
        throw new Error("x");
      }),
    ).toThrow("x");
    expect(scope.Buffer).toBeUndefined();
  });

  it("the real detector builds with it and judges exactly as under Node", () => {
    const underNode = new ZawgyiDetector();
    delete scope.Buffer;
    const inBrowser = withBase64Buffer(() => new ZawgyiDetector());
    scope.Buffer = realBuffer;
    for (const text of [ZG_SENTENCE, UNI_SENTENCE, ZG_BEACH, UNI_BEACH, "ဘုရား"]) {
      expect(inBrowser.getZawgyiProbability(text)).toBe(underNode.getZawgyiProbability(text));
    }
  });

  it("where a Buffer exists, it's left alone", () => {
    const own = scope.Buffer;
    withBase64Buffer(() => expect(scope.Buffer).toBe(own));
    expect(scope.Buffer).toBe(own);
  });
});

describe("loading", () => {
  afterEach(() => {
    vi.doUnmock("myanmar-tools");
    vi.resetModules();
  });

  it("once, then the same tools", async () => {
    expect(await loadZawgyiTools()).toBe(await loadZawgyiTools());
  });

  it("couldn't load (offline): nothing converted, no error — and tried again next time", async () => {
    vi.resetModules();
    let fail = true;
    vi.doMock("myanmar-tools", async () => {
      if (fail) throw new Error("chunk failed");
      return await vi.importActual("myanmar-tools");
    });
    const fresh = await import("@/lib/zawgyi");
    expect(await fresh.zawgyiToUnicode([ZG_SENTENCE])).toEqual([null]);
    fail = false;
    vi.resetModules();
    expect(await fresh.zawgyiToUnicode([ZG_SENTENCE])).toEqual([UNI_SENTENCE]);
  });
});
