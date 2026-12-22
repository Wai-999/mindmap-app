import type { NextRequest } from "next/server";

import { auth } from "@/lib/auth";
import { duplicateMindmap } from "@/lib/mindmap/duplicate";
import { getOwnedMindmap } from "@/lib/permissions";
import { jsonOk, jsonError, withKnownErrors } from "@/lib/api-response";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// What this route says when the database reports a race (3w-5a — api-response.ts).
const known = { notFound: "Mindmap not found" };

export const POST = withKnownErrors(async function POST(_request: NextRequest, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user) return jsonError("Unauthorized", 401);

  const { id } = await params;
  const mindmap = await getOwnedMindmap(session.user.id, id);
  if (!mindmap) return jsonError("Mindmap not found", 404);

  let copy: { id: string };
  try {
    copy = await duplicateMindmap(mindmap, session.user.id);
  } catch (err) {
    console.error("Duplicate failed", err);
    return jsonError("Couldn't copy this map's files. Nothing was created.", 500);
  }

  return jsonOk({ id: copy.id }, 201);
}, known);
