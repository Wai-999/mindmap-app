"use client";

import { useEffect, useLayoutEffect, useState, type RefObject } from "react";

const MIN_FONT_PX = 8;

// Bumps whenever the document finishes loading a webfont. Burmese text first lays out
// in a fallback font and then swaps to Noto Sans Myanmar (display: swap, loaded only
// when Burmese appears), which changes its size — anything measured before the swap
// has to be measured again.
function useFontsVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    if (!fonts) return;
    const bump = () => setVersion((v) => v + 1);
    fonts.addEventListener?.("loadingdone", bump);
    void fonts.ready?.then(bump);
    return () => fonts.removeEventListener?.("loadingdone", bump);
  }, []);
  return version;
}

/**
 * Largest font size (≤ maxPx) at which `box`'s content fits inside it without
 * overflowing, found by binary search on `sizer`'s font-size (the element whose font
 * size the content inherits). Used for polygon shapes, whose box is a fixed size: a
 * long label (or Burmese with its taller line height) used to spill past the outline
 * and get clipped. Returns maxPx when disabled.
 */
export function useFitFontSize(
  sizer: RefObject<HTMLElement | null>,
  box: RefObject<HTMLElement | null>,
  maxPx: number,
  enabled: boolean,
  contentKey: string,
): number {
  const fontsVersion = useFontsVersion();
  const [fitted, setFitted] = useState(maxPx);

  useLayoutEffect(() => {
    const sizerEl = sizer.current;
    const boxEl = box.current;
    if (!enabled || !sizerEl || !boxEl) return;

    const fits = () => boxEl.scrollHeight <= boxEl.clientHeight + 1 && boxEl.scrollWidth <= boxEl.clientWidth + 1;
    const original = sizerEl.style.fontSize;
    const tryPx = (px: number) => {
      sizerEl.style.fontSize = `${px}px`;
      return fits();
    };

    let best = Math.max(MIN_FONT_PX, Math.floor(maxPx));
    if (!tryPx(best)) {
      let lo = MIN_FONT_PX;
      let hi = best - 1;
      best = MIN_FONT_PX;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (tryPx(mid)) {
          best = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
    }
    sizerEl.style.fontSize = original;
    setFitted(best);
  }, [sizer, box, maxPx, enabled, contentKey, fontsVersion]);

  return enabled ? Math.min(fitted, maxPx) : maxPx;
}
