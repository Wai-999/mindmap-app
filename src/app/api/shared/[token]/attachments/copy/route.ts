import type { NextRequest } from "next/server";

import { resolveShareAccess } from "@/lib/permissions";
import { jsonOk, jsonError } from "@/lib/api-response";
import { copyAttachmentsInto, copyAttachmentsSchema } from "@/lib/mindmap/attachments";

interface RouteParams {
  params: Promise<{ token: string }>;
}

// Pasted or duplicated pictures/files through an edit link: only files already on
// this same map can be copied (the link grants nothing else).
export async function POST(request: NextRequest, { params }: RouteParams) {
  const { token } = await params;
  const result = await resolveShareAccess(token);
  if (!result.ok) {
    return result.reason === "expired"
      ? jsonError("This link has expired or was revoked", 410)
      : jsonError("Link not found", 404);
  }
  if (result.permission !== "EDIT") return jsonError("This link is view-only", 403);

  const parsed = copyAttachmentsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Invalid request", 400);

  const attachments = await copyAttachmentsInto(result.mindmap.id, [result.mindmap.id], parsed.data.items);
  return jsonOk({ attachments }, 201);
}
