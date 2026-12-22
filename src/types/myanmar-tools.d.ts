// myanmar-tools 1.1.3 (Google, Apache-2.0) ships no types; only what the app uses (3z).
declare module "myanmar-tools" {
  export class ZawgyiDetector {
    /** 0–1 that the text is Zawgyi; -Infinity when it has no Burmese letters. */
    getZawgyiProbability(text: string): number;
  }
  export class ZawgyiConverter {
    zawgyiToUnicode(text: string): string;
  }
}
