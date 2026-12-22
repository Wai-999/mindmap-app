import type { NextRequest } from "next/server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getOwnedMindmap } from "@/lib/permissions";
import { jsonOk, jsonError, jsonValidationError, withKnownErrors } from "@/lib/api-response";
import { readJsonBody } from "@/lib/read-json";
import { setMindmapTagsSchema } from "@/lib/validations/organization";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// What this route says when the database reports a race (3w-5a — api-response.ts).
const known = { notFound: "Mindmap not found" };

// Full replace: upserts each tag name (by this owner) and connects exactly that set,
// disconnecting any tag not in the new list. Simpler than separate add/remove
// endpoints for what's a small, infrequently-edited list per mindmap.
export const PUT = withKnownErrors(async function PUT(request: NextRequest, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user) return jsonError("Unauthorized", 401);

  const { id } = await params;
  const mindmap = await getOwnedMindmap(session.user.id, id);
  if (!mindmap) return jsonError("Mindmap not found", 404);

  const read = await readJsonBody(request);
  if (!read.ok) return read.response;
  const body = read.body;
  const parsed = setMindmapTagsSchema.safeParse(body);
  if (!parsed.success) return jsonValidationError(parsed.error);

  const uniqueNames = [...new Set(parsed.data.tagNames)];
  const tags = await Promise.all(
    uniqueNames.map((name) =>
      prisma.tag.upsert({
        where: { ownerId_name: { ownerId: session.user.id, name } },
        create: { name, ownerId: session.user.id },
        update: {},
        select: { id: true, name: true },
      }),
    ),
  );

  await prisma.mindmap.update({
    where: { id },
    data: { tags: { set: tags.map((t) => ({ id: t.id })) } },
  });

  return jsonOk({ tags });
}, known);
