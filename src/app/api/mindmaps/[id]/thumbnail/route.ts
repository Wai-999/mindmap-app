import type { NextRequest } from "next/server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { jsonError } from "@/lib/api-response";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// Only the pictures autosave writes (capture-thumbnail: JPEG; older saves: PNG).
const DATA_URL = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/;

/**
 * A dashboard card's picture, as an image. Owner only (404 otherwise, as for the map
 * itself); a map in Recently deleted keeps showing its picture there. The address
 * carries the map's updatedAt (?v=…), which every new picture moves, so the browser
 * may keep each one for good.
 */
export async function GET(_request: NextRequest, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user) return jsonError("Unauthorized", 401);

  const { id } = await params;
  const mindmap = await prisma.mindmap.findUnique({ where: { id }, select: { ownerId: true, thumbnail: true } });
  if (!mindmap || mindmap.ownerId !== session.user.id) return jsonError("Mindmap not found", 404);

  const picture = mindmap.thumbnail ? DATA_URL.exec(mindmap.thumbnail) : null;
  if (!picture) return jsonError("No picture", 404);

  const bytes = Buffer.from(picture[2], "base64");
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": picture[1],
      "Content-Length": String(bytes.length),
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
