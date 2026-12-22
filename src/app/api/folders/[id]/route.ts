import type { NextRequest } from "next/server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { jsonOk, jsonError, jsonValidationError, withKnownErrors } from "@/lib/api-response";
import { readJsonBody } from "@/lib/read-json";
import { renameFolderSchema } from "@/lib/validations/organization";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// What this route says when the database reports a race (3w-5a — api-response.ts).
const known = { notFound: "Folder not found" };

export const PATCH = withKnownErrors(async function PATCH(request: NextRequest, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user) return jsonError("Unauthorized", 401);

  const { id } = await params;
  const folder = await prisma.folder.findUnique({ where: { id } });
  if (!folder || folder.ownerId !== session.user.id) return jsonError("Folder not found", 404);

  const read = await readJsonBody(request);
  if (!read.ok) return read.response;
  const body = read.body;
  const parsed = renameFolderSchema.safeParse(body);
  if (!parsed.success) return jsonValidationError(parsed.error);

  const updated = await prisma.folder.update({
    where: { id },
    data: { name: parsed.data.name },
    select: { id: true, name: true },
  });
  return jsonOk({ folder: updated });
}, known);

// Mindmaps inside are unfiled (folderId -> null), not deleted, via the schema's
// onDelete: SetNull.
export const DELETE = withKnownErrors(async function DELETE(_request: NextRequest, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user) return jsonError("Unauthorized", 401);

  const { id } = await params;
  const folder = await prisma.folder.findUnique({ where: { id } });
  if (!folder || folder.ownerId !== session.user.id) return jsonError("Folder not found", 404);

  await prisma.folder.delete({ where: { id } });
  return jsonOk({ id });
}, known);
