// While a Liveblocks room is live, every connected client would otherwise autosave to
// the DB independently (a thundering herd of near-simultaneous PATCH requests for the
// same mindmap). Instead, exactly one client — the one with the numerically-lowest
// connectionId among everyone currently in the room — is responsible for saving.
// Every client computes this locally from its own connectionId and the others it can
// see; it self-heals on disconnect with no coordination primitive needed, since the
// next-lowest id in the remaining set naturally becomes elected on the next check.
export function isElectedSaver(selfConnectionId: number, otherConnectionIds: number[]): boolean {
  return otherConnectionIds.every((id) => selfConnectionId < id);
}

// Only connections that can actually write are eligible. A VIEW-link visitor holds a
// READ_ACCESS token and can never PATCH — if one of them (or the lingering ghost of a
// view-link tab that just navigated to an edit link) had the lowest connectionId, every
// real editor would defer to it and no one would persist anything to the database.
export function writerConnectionIds(
  others: readonly { connectionId: number; canWrite: boolean }[],
): number[] {
  return others.filter((other) => other.canWrite).map((other) => other.connectionId);
}
