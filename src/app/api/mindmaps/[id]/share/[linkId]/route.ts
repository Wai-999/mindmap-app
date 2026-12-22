import type { NextRequest } from "next/server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getOwnedMindmap } from "@/lib/permissions";
import { jsonOk, jsonError, jsonValidationError, withKnownErrors } from "@/lib/api-response";
import { readJsonBody } from "@/lib/read-json";
import { updateShareLinkSchema } from "@/lib/validations/share";
import { getLiveblocksClient, isLiveblocksConfigured } from "@/lib/liveblocks/config";
import { mindmapRoomId } from "@/lib/liveblocks/room-id";
import { announceShareLinksChanged } from "@/lib/liveblocks/share-links-changed";

interface RouteParams {
  params: Promise<{ id: string; linkId: string }>;
}

async function assertLinkOwnership(userId: string, mindmapId: string, linkId: string) {
  const mindmap = await getOwnedMindmap(userId, mindmapId);
  if (!mindmap) return null;

  const link = await prisma.shareLink.findUnique({ where: { id: linkId } });
  if (!link || link.mindmapId !== mindmapId) return null;
  return link;
}

// What this route says when the database reports a race (3w-5a — api-response.ts).
const known = { notFound: "Share link not found" };

export const PATCH = withKnownErrors(async function PATCH(request: NextRequest, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user) return jsonError("Unauthorized", 401);

  const { id, linkId } = await params;
  const link = await assertLinkOwnership(session.user.id, id, linkId);
  if (!link) return jsonError("Share link not found", 404);

  const read = await readJsonBody(request);
  if (!read.ok) return read.response;
  const body = read.body ?? {};
  const parsed = updateShareLinkSchema.safeParse(body);
  if (!parsed.success) return jsonValidationError(parsed.error);

  const updated = await prisma.shareLink.update({
    where: { id: linkId },
    data: {
      ...(parsed.data.permission ? { permission: parsed.data.permission } : {}),
      // Turned off (soft: the row stays), or back on — the Share dialog's Undo (3w-3).
      ...(parsed.data.revoke === true ? { revokedAt: new Date() } : {}),
      ...(parsed.data.revoke === false ? { revokedAt: null } : {}),
    },
  });

  await tellOpenTabs(id);
  return jsonOk({ id: updated.id });
}, known);

export const DELETE = withKnownErrors(async function DELETE(_request: NextRequest, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user) return jsonError("Unauthorized", 401);

  const { id, linkId } = await params;
  const link = await assertLinkOwnership(session.user.id, id, linkId);
  if (!link) return jsonError("Share link not found", 404);

  await prisma.shareLink.delete({ where: { id: linkId } });
  await tellOpenTabs(id);
  return jsonOk({ id: linkId });
}, known);

// Visitors who have the map open check their link again (3w-3).
async function tellOpenTabs(mindmapId: string) {
  if (isLiveblocksConfigured()) await announceShareLinksChanged(getLiveblocksClient(), mindmapRoomId(mindmapId));
}
