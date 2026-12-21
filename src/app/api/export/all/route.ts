import { Readable } from "stream";

import { auth } from "@/lib/auth";
import { jsonError } from "@/lib/api-response";
import { buildLibraryZip } from "@/lib/export/library-zip";

// "Export all maps" (dashboard account menu): every map, its files, folders and tags
// in one zip, streamed as it's written.
export async function GET() {
  const session = await auth();
  if (!session?.user) return jsonError("Unauthorized", 401);

  const zip = await buildLibraryZip(session.user.id);
  const stream = zip.generateNodeStream({
    type: "nodebuffer",
    streamFiles: true,
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
  // The computer's own date (the desktop server runs on it), not UTC's.
  const now = new Date();
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  // jszip hands back an old-style stream; wrap() adapts it (with backpressure).
  return new Response(Readable.toWeb(new Readable().wrap(stream)) as ReadableStream, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="mindmap-library-${day}.zip"`,
      "Cache-Control": "no-store",
    },
  });
}
