// A room keeps its own copy of the map, and the saving tab writes that copy to the
// database. A tab that edits without the room — its live connection blocked by a network,
// an outage, the sign-in limit — saves straight to the database instead. The room then
// still holds the older copy, and the next tab to join used to merge that older copy in as
// if someone had just made it: the newer edits were undone, and saved that way (3w-1b,
// found by the full web e2e).
//
// So the room also records which saved copy its own copy matches: the map's updatedAt,
// stamped by the server when it fills the room and moved on by each save. A tab whose
// saved copy is newer than the room's stamp knows the room is behind.

/** The room's copy is older than this saved copy. Unknown either side (an older room) → false. */
export function roomIsBehind(roomSavedAt: string | null | undefined, savedAt: string | null | undefined): boolean {
  if (!roomSavedAt || !savedAt) return false;
  const room = Date.parse(roomSavedAt);
  const saved = Date.parse(savedAt);
  return Number.isFinite(room) && Number.isFinite(saved) && room < saved;
}
