// 3z (C35-B): Burmese text that arrives in Zawgyi — the older font encoding still common in
// messages and documents — is recognised and converted to Unicode, so it shows, sorts and
// searches like everything else. Unicode is never put through the converter: it would
// break it (ကျော်ဇော → ကြျောဇော). Google's myanmar-tools does both; it's loaded only when
// text with Burmese letters arrives.

import { hasMyanmar } from "@/lib/i18n/script";

export { hasMyanmar };

// Measured on Google's own samples (government notices, the UDHR; DECISION_LOG #355):
// whole lines separate cleanly (Unicode ≤ 0.001, Zawgyi ≥ 0.05), single words less so —
// at 0.95, 22 of 1597 Unicode words looked like Zawgyi; at 0.999, 2 (92% of Zawgyi
// words still caught). So one word must be nearly certain; more to go on, 0.95 (Google's
// own suggestion).
export const ZAWGYI_THRESHOLD = 0.95;
export const ZAWGYI_THRESHOLD_ONE_WORD = 0.999;
// Then word by word, so a Unicode word sharing a line with Zawgyi ones isn't broken: of
// the words conversion would change, 96% of Unicode ones score below 0.05 and no Zawgyi
// one does (0 of 1497). A line that is itself clearly Unicode is left whole.
const CLEARLY_UNICODE = 0.05;

export interface ZawgyiTools {
  probability(text: string): number;
  toUnicode(text: string): string;
}

function burmeseWords(text: string): number {
  return text.split(/\s+/).filter(hasMyanmar).length;
}

/**
 * Which of these texts to convert, and to what (null: leave it). They're judged together —
 * a pasted outline has more to go on than any one of its lines.
 */
export function convertZawgyiTexts(texts: string[], tools: ZawgyiTools): (string | null)[] {
  const none = texts.map(() => null);
  const burmese = texts.filter(hasMyanmar).join("\n");
  if (!burmese) return none;
  const threshold = burmeseWords(burmese) >= 2 ? ZAWGYI_THRESHOLD : ZAWGYI_THRESHOLD_ONE_WORD;
  if (!(tools.probability(burmese) > threshold)) return none;
  return texts.map((text) => {
    if (!hasMyanmar(text) || tools.probability(text) < CLEARLY_UNICODE) return null;
    const unicode = text
      .split(/(\s+)/)
      .map((word) => (hasMyanmar(word) && tools.probability(word) >= CLEARLY_UNICODE ? tools.toUnicode(word) : word))
      .join("");
    return unicode === text ? null : unicode;
  });
}

/**
 * The library decodes its model with Node's Buffer. In a browser that has none, it's lent
 * a base64 decoder for that one moment (decoding runs once, synchronously, inside the
 * detector's constructor) and taken back, so nothing else ever sees a Buffer that isn't one.
 */
export function withBase64Buffer<T>(make: () => T): T {
  const scope = globalThis as { Buffer?: unknown };
  if (typeof scope.Buffer !== "undefined") return make();
  scope.Buffer = function decodeBase64(base64: string) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  };
  try {
    return make();
  } finally {
    delete scope.Buffer;
  }
}

let loading: Promise<ZawgyiTools> | null = null;

/** Loaded once, on first use; a failed load (offline) is tried again next time. */
export function loadZawgyiTools(): Promise<ZawgyiTools> {
  loading ??= import("myanmar-tools")
    .then(({ ZawgyiDetector, ZawgyiConverter }) => {
      const detector = withBase64Buffer(() => new ZawgyiDetector());
      const converter = new ZawgyiConverter();
      return {
        probability: (text: string) => detector.getZawgyiProbability(text),
        toUnicode: (text: string) => converter.zawgyiToUnicode(text),
      };
    })
    .catch((error: unknown) => {
      loading = null;
      throw error;
    });
  return loading;
}

/** convertZawgyiTexts, loading the tools if needed; if they can't load, nothing is converted. */
export async function zawgyiToUnicode(texts: string[]): Promise<(string | null)[]> {
  if (!texts.some(hasMyanmar)) return texts.map(() => null);
  try {
    return convertZawgyiTexts(texts, await loadZawgyiTools());
  } catch {
    return texts.map(() => null);
  }
}

/** One text, line by line (a Unicode line in it is left alone); null if nothing changes. */
export async function zawgyiTextToUnicode(text: string): Promise<string | null> {
  const lines = text.split("\n");
  const converted = await zawgyiToUnicode(lines);
  if (converted.every((line) => line === null)) return null;
  return lines.map((line, i) => converted[i] ?? line).join("\n");
}
