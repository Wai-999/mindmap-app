// 2b-20: people who ask their system for less motion (macOS: Accessibility ▸ Display ▸
// Reduce motion; Windows: Animation effects off) get it here too. CSS transitions and
// animations are cut in globals.css; the canvas's camera glides are JavaScript, so
// they ask this instead.

const REDUCE = "(prefers-reduced-motion: reduce)";

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(REDUCE).matches;
}

/** An animation's length in ms — or 0, a jump, when less motion was asked for. */
export function motionMs(ms: number): number {
  return prefersReducedMotion() ? 0 : ms;
}
