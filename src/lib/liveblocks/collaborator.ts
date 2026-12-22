// Who's who in a live room (3w-4, report C38-A): the same person shows in the same colour
// in every tab, on every device, every time — worked out from the id the server gave
// them, by whoever shows it — with an initial a reader recognises.

// Darker shades of the node swatches' hues: white initials read at 4.6:1 or better on
// each, and as selection rings each stands out 3:1 or better on the light and dark canvas.
export const COLLABORATOR_COLORS = [
  "#4f46e5", // indigo
  "#db2777", // pink
  "#b45309", // amber
  "#047857", // emerald
  "#2563eb", // blue
  "#7c3aed", // violet
  "#dc2626", // red
  "#0f766e", // teal
] as const;

/** FNV-1a: tiny, fast, and the same everywhere for the same text. */
export function hashText(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function collaboratorColor(id: string): string {
  return COLLABORATOR_COLORS[hashText(id) % COLLABORATOR_COLORS.length];
}

/**
 * Someone else in the room: their colour from their id. (A tab of an older version, or a
 * connection without an id, still has the colour it chose for itself.)
 */
export function colorOf(other: { id?: string; presence: { color?: string } }): string {
  return other.id ? collaboratorColor(other.id) : other.presence.color || "var(--muted-foreground)";
}

/** "Guest 482": the same visitor gets the same number each time (see guest-id.ts). */
export function guestNameFor(guestId: string): string {
  return `Guest ${100 + (hashText(guestId) % 900)}`;
}

// A Myanmar consonant (or great sa) only starts a new syllable when it isn't killed by
// asat (်) and isn't stacked under the one before (္) — "ကျော်", "မင်္ဂ", "ဗိုလ်".
const MY_CONSONANT = /[\u1000-\u1021\u103F]/;
const MY_SYLLABLE_START = /[\u1000-\u102A\u103F]/; // consonants and independent vowels
const MY_NEW_SYLLABLE = /[\u1023-\u102A\u1040-\u104F]/; // independent vowels, digits, signs
const MY_LETTER_OR_MARK = /[\u1000-\u109F]/;
const LONGEST_INITIAL = 8; // code points; a longer first syllable (a stack) gives its first letter

function firstMyanmarSyllable(chars: string[]): string | null {
  // Zawgyi text writes ေ before its consonant, so there each ေ starts a syllable.
  const zawgyiOrder = chars[0] === "\u1031";
  const start = zawgyiOrder ? 1 : 0;
  if (!chars[start] || !MY_SYLLABLE_START.test(chars[start])) return null;
  let end = start + 1;
  for (; end < chars.length; end++) {
    const c = chars[end];
    if (!MY_LETTER_OR_MARK.test(c) || MY_NEW_SYLLABLE.test(c) || (zawgyiOrder && c === "\u1031")) break;
    // The dot below (့) is stored before asat: "င့်" is still a killed င.
    const next = chars[end + 1] === "\u1037" ? chars[end + 2] : chars[end + 1];
    const killedOrStacked = next === "\u103A" || next === "\u1039" || chars[end - 1] === "\u1039";
    if (MY_CONSONANT.test(c) && !killedOrStacked) break;
  }
  return end <= LONGEST_INITIAL ? chars.slice(0, end).join("") : null;
}

function firstGrapheme(text: string): string {
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    const first = new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)[Symbol.iterator]().next();
    if (!first.done) return first.value.segment;
  }
  return Array.from(text)[0] ?? "";
}

/**
 * A Burmese syllable can be two or three letters wide where a Latin initial or an emoji is
 * one: such an initial is set smaller, so it stays inside its circle.
 */
export function isWideInitial(initial: string): boolean {
  return Array.from(initial).length > 2;
}

/**
 * The first letter as a reader sees it: a whole Burmese syllable ("ကျော်", not "က" or
 * "ကျေ"), a whole emoji or accented letter — never half of one.
 */
export function initialOf(name: string): string {
  const text = name.trim();
  if (!text) return "?";
  return (firstMyanmarSyllable(Array.from(text)) ?? firstGrapheme(text)).toLocaleUpperCase();
}
