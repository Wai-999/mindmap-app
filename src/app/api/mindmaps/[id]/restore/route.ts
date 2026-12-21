import type { NextRequest } from "next/server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getOwnedMindmap } from "@/lib/permissions";
import { jsonOk, jsonError } from "@/lib/api-response";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// Brings a map back from Recently Deleted: it shows on the dashboard again (in its
// folder, if that still exists) and its share links work again.
export async function POST(_request: NextRequest, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user) return jsonError("Unauthorized", 401);

  const { id } = await params;
  const mindmap = await getOwnedMindmap(session.user.id, id, { includeDeleted: true });
  if (!mindmap) return jsonError("Mindmap not found", 404);

  if (mindmap.deletedAt) await prisma.mindmap.update({ where: { id }, data: { deletedAt: null } });
  return jsonOk({ id });
}
