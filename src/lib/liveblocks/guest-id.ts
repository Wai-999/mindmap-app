// A share-link visitor has no account, so the server used to give every visitor of a
// link the same room id (anon:<token>): two people on one link looked like one, and a
// visitor's colour and "Guest 123" name changed on every reload. Each browser now keeps
// one random id for itself and sends it with the room sign-in (3w-4). It's only a
// label — what a visitor may do still comes from the link alone.

import { guestNameFor } from "@/lib/liveblocks/collaborator";

export const GUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const KEY = "mindmap:guest-id";
let thisTab: string | null = null; // when the browser won't keep it

export function guestId(): string {
  try {
    const kept = localStorage.getItem(KEY);
    if (kept && GUEST_ID_PATTERN.test(kept)) return kept;
  } catch {
    // storage blocked: keep one for this tab
  }
  thisTab ??= newGuestId();
  try {
    localStorage.setItem(KEY, thisTab);
  } catch {
    // as above
  }
  return thisTab;
}

/** "Guest 482" — the same each visit from this browser. ("Guest" on the server: no browser.) */
export function visitorName(): string {
  return typeof window === "undefined" ? "Guest" : guestNameFor(guestId());
}

function newGuestId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
