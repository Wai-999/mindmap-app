import type { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { jsonOk, jsonError, jsonConflict, jsonValidationError, withKnownErrors } from "@/lib/api-response";
import { readJsonBody } from "@/lib/read-json";
import { updateTagSchema } from "@/lib/validations/organization";

interface RouteParams {
  params: Promise<{ id: string }>;
}

async function ownedTag(ownerId: string, id: string) {
  const tag = await prisma.tag.findUnique({ where: { id }, select: { id: true, name: true, ownerId: true } });
  return tag && tag.ownerId === ownerId ? tag : null;
}

// What this route says when the database reports a race (3w-5a — api-response.ts).
const known = { notFound: "Tag not found", conflict: "A tag with that name already exists" };

/**
 * Rename a tag ({ name }) or merge it into another of yours ({ mergeInto }): every
 * map with it gets the other tag, then it's deleted. Renaming to a name another tag
 * already has answers 409 with that tag, so the app can offer to merge instead.
 */
export const PATCH = withKnownErrors(async function PATCH(request: NextRequest, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user) return jsonError("Unauthorized", 401);
  const ownerId = session.user.id;

  const { id } = await params;
  const tag = await ownedTag(ownerId, id);
  if (!tag) return jsonError("Tag not found", 404);

  const read = await readJsonBody(request);
  if (!read.ok) return read.response;
  const body = read.body;
  const parsed = updateTagSchema.safeParse(body);
  if (!parsed.success) return jsonValidationError(parsed.error);

  if ("mergeInto" in parsed.data) {
    const targetId = parsed.data.mergeInto;
    if (targetId === id) return jsonError("A tag can't be merged into itself", 400);
    const target = await ownedTag(ownerId, targetId);
    if (!target) return jsonError("Tag not found", 404);

    const maps = await prisma.mindmap.findMany({ where: { ownerId, tags: { some: { id } } }, select: { id: true } });
    await prisma.$transaction([
      prisma.tag.update({
        where: { id: targetId },
        data: { mindmaps: { connect: maps.map((m) => ({ id: m.id })) } },
      }),
      prisma.tag.delete({ where: { id } }),
    ]);
    return jsonOk({ tag: { id: target.id, name: target.name }, merged: maps.length });
  }

  const { name } = parsed.data;
  if (name === tag.name) return jsonOk({ tag: { id, name } });
  const clash = await prisma.tag.findUnique({
    where: { ownerId_name: { ownerId, name } },
    select: { id: true, name: true },
  });
  if (clash) return jsonConflict("A tag with that name already exists", { tag: clash });
  try {
    const updated = await prisma.tag.update({ where: { id }, data: { name }, select: { id: true, name: true } });
    return jsonOk({ tag: updated });
  } catch (err) {
    // Taken by another request in the meantime.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return jsonError("A tag with that name already exists", 409);
    }
    throw err;
  }
}, known);

/** Delete a tag: it comes off every map that had it; the maps stay. */
export const DELETE = withKnownErrors(async function DELETE(_request: NextRequest, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user) return jsonError("Unauthorized", 401);

  const { id } = await params;
  if (!(await ownedTag(session.user.id, id))) return jsonError("Tag not found", 404);

  await prisma.tag.delete({ where: { id } });
  return jsonOk({ id });
}, known);
