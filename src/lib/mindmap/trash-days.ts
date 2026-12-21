// How long a map stays in Recently Deleted. No server imports here, so the dashboard
// (client) and the purge (server) share one number.

export const TRASH_RETENTION_DAYS = 30;
export const TRASH_RETENTION_MS = TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days left before a map deleted at `deletedAt` is removed for good (0 = today). */
export function daysLeftInTrash(deletedAt: Date | string, now = Date.now()): number {
  const left = new Date(deletedAt).getTime() + TRASH_RETENTION_MS - now;
  return Math.max(0, Math.ceil(left / DAY_MS));
}
