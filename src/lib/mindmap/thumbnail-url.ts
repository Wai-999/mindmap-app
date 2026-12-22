/**
 * A dashboard card's picture, fetched on its own (GET /api/mindmaps/[id]/thumbnail)
 * instead of riding along in the page as base64. Every save that changes the picture
 * also moves updatedAt, so the time in the address names this version of it and the
 * browser can keep it for good.
 */
export function thumbnailUrl(id: string, updatedAt: Date | string): string {
  return `/api/mindmaps/${encodeURIComponent(id)}/thumbnail?v=${new Date(updatedAt).getTime()}`;
}
