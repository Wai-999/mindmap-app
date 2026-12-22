import type { NextRequest } from "next/server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getOwnedMindmap } from "@/lib/permissions";
import { jsonOk, jsonError, jsonConflict, jsonValidationError, withKnownErrors } from "@/lib/api-response";
import { readJsonBody } from "@/lib/read-json";
import { updateMindmapSchema } from "@/lib/validations/mindmap";
import { decodeContent, decodeErrorMessage, MindmapContentDecodeError } from "@/lib/mindmap/content-codec";
import { applyMindmapUpdate } from "@/lib/mindmap/update-content";
import { deleteMindmapForever } from "@/lib/mindmap/trash";
import { getLiveblocksClient, isLiveblocksConfigured } from "@/lib/liveblocks/config";
import { mindmapRoomId } from "@/lib/liveblocks/room-id";
import { setRoomTitle } from "@/lib/liveblocks/room-title";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user) return jsonError("Unauthorized", 401);

  const { id } = await params;
  const mindmap = await getOwnedMindmap(session.user.id, id);
  if (!mindmap) return jsonError("Mindmap not found", 404);

  try {
    return jsonOk({
      id: mindmap.id,
      title: mindmap.title,
      content: decodeContent(mindmap.content),
      updatedAt: mindmap.updatedAt.toISOString(),
    });
  } catch (err) {
    if (err instanceof MindmapContentDecodeError) {
      return jsonError(decodeErrorMessage(err), 500);
    }
    throw err;
  }
}

// What this route says when the database reports a race (3w-5a — api-response.ts).
const known = { notFound: "Mindmap not found" };

export const PATCH = withKnownErrors(async function PATCH(request: NextRequest, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user) return jsonError("Unauthorized", 401);

  const { id } = await params;
  const mindmap = await getOwnedMindmap(session.user.id, id);
  if (!mindmap) return jsonError("Mindmap not found", 404);

  const contentLength = request.headers.get("content-length");
  if (contentLength && Number(contentLength) > 2_000_000) {
    return jsonError("Payload too large", 413);
  }

  const read = await readJsonBody(request);
  if (!read.ok) return read.response;
  const body = read.body;
  const parsed = updateMindmapSchema.safeParse(body);
  if (!parsed.success) return jsonValidationError(parsed.error);

  try {
    const result = await applyMindmapUpdate(mindmap, parsed.data);
    if (!result.ok) {
      return jsonConflict("Conflict: mindmap was modified elsewhere", {
        content: result.content,
        updatedAt: result.updatedAt,
      });
    }

    // A rename on its own (the dashboard's Rename; the editor always saves the canvas
    // with it): the map's live room keeps its own copy of the title, which the next tab
    // to open the map would otherwise take — and save back over this one.
    const { title, content } = parsed.data;
    if (title !== undefined && content === undefined && title !== mindmap.title && isLiveblocksConfigured()) {
      await setRoomTitle(getLiveblocksClient(), mindmapRoomId(id), title);
    }

    return jsonOk({ updatedAt: result.updatedAt });
  } catch (err) {
    if (err instanceof MindmapContentDecodeError) {
      return jsonError(decodeErrorMessage(err), 500);
    }
    throw err;
  }
}, known);

// Used only by navigator.sendBeacon on page unload/visibility-hidden (see
// store/autosave.ts's flushOnUnload) — sendBeacon can only send POST and can't
// read a response, so this mirrors PATCH's content-save path but skips the
// conflict-retry dance (nothing could act on the result anyway) and always
// answers with a bare 202. The client's own pending-save queue, not this
// response, is what actually guarantees a failed beacon gets retried later.
export const POST = withKnownErrors(async function POST(request: NextRequest, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user) return new Response(null, { status: 401 });

  const { id } = await params;
  const mindmap = await getOwnedMindmap(session.user.id, id);
  if (!mindmap) return new Response(null, { status: 404 });

  const contentLength = request.headers.get("content-length");
  if (contentLength && Number(contentLength) > 2_000_000) {
    return new Response(null, { status: 413 });
  }

  const read = await readJsonBody(request);
  if (!read.ok) return new Response(null, { status: 415 });
  const body = read.body;
  const parsed = updateMindmapSchema.safeParse(body);
  if (!parsed.success) return new Response(null, { status: 400 });

  try {
    await applyMindmapUpdate(mindmap, parsed.data);
  } catch {
    // Decode failures on the (rare) 409 path aren't actionable from a beacon —
    // swallow and let a later real PATCH surface the error properly.
  }
  return new Response(null, { status: 202 });
}, known);

// Moves the map to Recently Deleted (restorable for 30 days). With ?permanent=1 it is
// removed for good, files included — from Recently Deleted or straight away.
export const DELETE = withKnownErrors(async function DELETE(request: NextRequest, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user) return jsonError("Unauthorized", 401);

  const { id } = await params;
  const mindmap = await getOwnedMindmap(session.user.id, id, { includeDeleted: true });
  if (!mindmap) return jsonError("Mindmap not found", 404);

  if (request.nextUrl.searchParams.get("permanent") === "1") {
    await deleteMindmapForever(id);
    return jsonOk({ id, permanent: true });
  }
  // updatedAt stays: it's the save-conflict check, and nothing in the map changed.
  const deletedAt = mindmap.deletedAt ?? new Date();
  if (!mindmap.deletedAt) await prisma.mindmap.update({ where: { id }, data: { deletedAt } });
  return jsonOk({ id, deletedAt: deletedAt.toISOString() });
}, known);
