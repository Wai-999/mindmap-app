import type { NextRequest } from "next/server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { jsonOk, jsonError, jsonValidationError, withKnownErrors } from "@/lib/api-response";
import { readJsonBody } from "@/lib/read-json";
import { createMindmapSchema } from "@/lib/validations/mindmap";
import { encodeContent } from "@/lib/mindmap/content-codec";
import { createSeedContent } from "@/lib/mindmap/defaults";
import { getTemplate } from "@/lib/mindmap/templates";
import { thumbnailUrl } from "@/lib/mindmap/thumbnail-url";
import type { MindmapSummary } from "@/types/mindmap";

export async function GET() {
  const session = await auth();
  if (!session?.user) return jsonError("Unauthorized", 401);

  const mindmaps = await prisma.mindmap.findMany({
    where: { ownerId: session.user.id, deletedAt: null },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      title: true,
      updatedAt: true,
      createdAt: true,
      folderId: true,
      tags: { select: { id: true, name: true } },
    },
  });
  // Pictures are fetched from their own address (as on the dashboard), not sent here.
  const pictured = new Set(
    (
      await prisma.mindmap.findMany({
        where: { ownerId: session.user.id, deletedAt: null, thumbnail: { not: null } },
        select: { id: true },
      })
    ).map((m) => m.id),
  );

  const summaries: MindmapSummary[] = mindmaps.map((m) => ({
    id: m.id,
    title: m.title,
    updatedAt: m.updatedAt.toISOString(),
    createdAt: m.createdAt.toISOString(),
    thumbnail: pictured.has(m.id) ? thumbnailUrl(m.id, m.updatedAt) : null,
    folderId: m.folderId,
    tags: m.tags,
  }));

  return jsonOk(summaries);
}

// What this route says when the database reports a race (3w-5a — api-response.ts).
const known = { parentGone: "Folder not found" };

export const POST = withKnownErrors(async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user) return jsonError("Unauthorized", 401);

  const read = await readJsonBody(request);
  if (!read.ok) return read.response;
  const body = read.body ?? {};
  const parsed = createMindmapSchema.safeParse(body);
  if (!parsed.success) return jsonValidationError(parsed.error);

  // Imported content (the Import dialog's "Open as a new map") is used as given. Else a
  // known template seeds its content and (unless the caller named one) its title; an
  // unknown/absent template falls back to the plain single-node seed.
  const template = parsed.data.templateId ? getTemplate(parsed.data.templateId) : undefined;
  const title = parsed.data.title ?? template?.name ?? "Untitled Mindmap";
  const content = parsed.data.content ?? (template ? template.build() : createSeedContent());

  const mindmap = await prisma.mindmap.create({
    data: {
      title,
      content: encodeContent(content),
      ownerId: session.user.id,
    },
  });

  return jsonOk({ id: mindmap.id }, 201);
}, known);
