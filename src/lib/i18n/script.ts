// Myanmar (Burmese) script ranges: the main block, Extended-A and Extended-B.
const MYANMAR = /[\u1000-\u109F\uAA60-\uAA7F\uA9E0-\uA9FF]/;

export function hasMyanmar(text: string | null | undefined): boolean {
  return !!text && MYANMAR.test(text);
}

// Burmese stacks vowel signs and medials above and below the base letter; at the
// app's normal tight line height (leading-snug, 1.375) those marks collide with the
// next line or get clipped by the node's box. 1.6 gives them room. lang="my" lets the
// browser pick Myanmar shaping/fonts and screen readers the right voice.
// Append the class AFTER any other leading-* class so tailwind-merge keeps it.
export function myanmarTextProps(text: string | null | undefined, opts: { polygon?: boolean } = {}) {
  if (!hasMyanmar(text)) return { lang: undefined, className: "" };
  return { lang: "my", className: opts.polygon ? "leading-[1.6] py-[0.15em]" : "leading-[1.6]" };
}
