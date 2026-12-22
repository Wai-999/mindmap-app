import type { NextRequest } from "next/server";

import { resolveShareAccess } from "@/lib/permissions";
import { jsonOk, jsonError, withKnownErrors } from "@/lib/api-response";
import { readJsonBody } from "@/lib/read-json";
import { copyAttachmentsInto, copyAttachmentsSchema } from "@/lib/mindmap/attachments";
import { limitSharedRequest } from "@/lib/share/shared-rate-limit";

interface RouteParams {
  params: Promise<{ token: string }>;
}

// What this route says when the database reports a race (3w-5a — api-response.ts).
const known = { notFound: "Link not found" };

// Pasted or duplicated pictures/files through an edit link: only files already on
// this same map can be copied (the link grants nothing else).
export const POST = withKnownErrors(async function POST(request: NextRequest, { params }: RouteParams) {
  const limited = limitSharedRequest(request, "upload");
  if (limited) return limited;
  const { token } = await params;
  const result = await resolveShareAccess(token);
  if (!result.ok) {
    return result.reason === "expired"
      ? jsonError("This link has expired or was revoked", 410)
      : jsonError("Link not found", 404);
  }
  if (result.permission !== "EDIT") return jsonError("This link is view-only", 403);

  const read = await readJsonBody(request);
  if (!read.ok) return read.response;
  const parsed = copyAttachmentsSchema.safeParse(read.body);
  if (!parsed.success) return jsonError("Invalid request", 400);

  const attachments = await copyAttachmentsInto(result.mindmap.id, [result.mindmap.id], parsed.data.items);
  return jsonOk({ attachments }, 201);
}, known);
