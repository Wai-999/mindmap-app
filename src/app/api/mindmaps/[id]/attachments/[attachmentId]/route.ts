import type { NextRequest } from "next/server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { storage } from "@/lib/storage";
import { getOwnedMindmap } from "@/lib/permissions";
import { jsonOk, jsonError, withKnownErrors } from "@/lib/api-response";
import { deleteAttachment, contentDisposition, isInlineSafeMimeType } from "@/lib/mindmap/attachments";

interface RouteParams {
  params: Promise<{ id: string; attachmentId: string }>;
}

export async function GET(_request: NextRequest, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user) return jsonError("Unauthorized", 401);

  const { id, attachmentId } = await params;
  const mindmap = await getOwnedMindmap(session.user.id, id);
  if (!mindmap) return jsonError("Mindmap not found", 404);

  const attachment = await prisma.attachment.findUnique({ where: { id: attachmentId } });
  if (!attachment || attachment.mindmapId !== id) return jsonError("Attachment not found", 404);

  const buffer = await storage.read(attachment.id).catch(() => null);
  if (!buffer) return jsonError("File not found", 404);

  const inlineSafe = isInlineSafeMimeType(attachment.mimeType);
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": inlineSafe ? attachment.mimeType : "application/octet-stream",
      "Content-Disposition": contentDisposition(inlineSafe ? "inline" : "attachment", attachment.name),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
}

// What this route says when the database reports a race (3w-5a — api-response.ts).
const known = { notFound: "Attachment not found", parentGone: "Mindmap not found" };

export const DELETE = withKnownErrors(async function DELETE(_request: NextRequest, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user) return jsonError("Unauthorized", 401);

  const { id, attachmentId } = await params;
  const mindmap = await getOwnedMindmap(session.user.id, id);
  if (!mindmap) return jsonError("Mindmap not found", 404);

  const attachment = await prisma.attachment.findUnique({ where: { id: attachmentId } });
  if (!attachment || attachment.mindmapId !== id) return jsonError("Attachment not found", 404);

  await deleteAttachment(attachment);
  return jsonOk({ id: attachmentId });
}, known);
