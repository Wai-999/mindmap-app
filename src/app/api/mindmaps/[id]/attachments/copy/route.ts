import type { NextRequest } from "next/server";

import { auth } from "@/lib/auth";
import { getOwnedMindmap } from "@/lib/permissions";
import { jsonOk, jsonError, withKnownErrors } from "@/lib/api-response";
import { readJsonBody } from "@/lib/read-json";
import { copyAttachmentsInto, copyAttachmentsSchema } from "@/lib/mindmap/attachments";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// What this route says when the database reports a race (3w-5a — api-response.ts).
const known = { notFound: "Mindmap not found" };

// Pasted or duplicated pictures/files: copies them onto this map for the new ideas.
// The files may come from this map or another map the same person owns.
export const POST = withKnownErrors(async function POST(request: NextRequest, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user) return jsonError("Unauthorized", 401);

  const { id } = await params;
  const mindmap = await getOwnedMindmap(session.user.id, id);
  if (!mindmap) return jsonError("Mindmap not found", 404);

  const read = await readJsonBody(request);
  if (!read.ok) return read.response;
  const parsed = copyAttachmentsSchema.safeParse(read.body);
  if (!parsed.success) return jsonError("Invalid request", 400);

  const allowed = [id];
  const sourceId = parsed.data.sourceMindmapId;
  if (sourceId && sourceId !== id && (await getOwnedMindmap(session.user.id, sourceId))) allowed.push(sourceId);

  const attachments = await copyAttachmentsInto(id, allowed, parsed.data.items);
  return jsonOk({ attachments }, 201);
}, known);
