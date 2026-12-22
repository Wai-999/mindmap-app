import type { NextRequest } from "next/server";

import { resolveShareAccess } from "@/lib/permissions";
import { jsonOk, jsonError } from "@/lib/api-response";
import { limitSharedRequest } from "@/lib/share/shared-rate-limit";

interface RouteParams {
  params: Promise<{ token: string }>;
}

// What this link allows right now — asked by a visitor's open tab when the owner changes
// the map's links, when the link's time runs out, or on coming back to the tab (3w-3).
// Small on purpose: no map content.
export async function GET(request: NextRequest, { params }: RouteParams) {
  const limited = limitSharedRequest(request, "read");
  if (limited) return limited;
  const { token } = await params;
  const result = await resolveShareAccess(token);
  if (!result.ok) {
    return result.reason === "expired"
      ? jsonError("This link has expired or was revoked", 410)
      : jsonError("Link not found", 404);
  }
  return jsonOk({ permission: result.permission });
}
