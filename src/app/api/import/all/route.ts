import type { NextRequest } from "next/server";

import { auth } from "@/lib/auth";
import { jsonError, jsonOk, withKnownErrors } from "@/lib/api-response";
import { importLibraryZip, LibraryImportError } from "@/lib/export/library-zip";

const MAX_ARCHIVE_BYTES = 250 * 1024 * 1024;

// "Import maps" (dashboard account menu): a zip from "Export all maps" (or any zip of
// .mindmap.json files). Always creates new maps; never overwrites existing ones.
export const POST = withKnownErrors(async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user) return jsonError("Unauthorized", 401);

  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_ARCHIVE_BYTES) return jsonError("Archive too large (max 250MB)", 413);

  const formData = await request.formData().catch(() => null);
  const file = formData?.get("file");
  if (!(file instanceof File)) return jsonError("No file uploaded", 400);
  if (file.size > MAX_ARCHIVE_BYTES) return jsonError("Archive too large (max 250MB)", 413);

  try {
    const result = await importLibraryZip(Buffer.from(await file.arrayBuffer()), session.user.id);
    return jsonOk(result, result.imported.length > 0 ? 201 : 200);
  } catch (err) {
    if (err instanceof LibraryImportError) return jsonError(err.message, 400);
    console.error("Import failed", err);
    return jsonError("Import failed", 500);
  }
});
