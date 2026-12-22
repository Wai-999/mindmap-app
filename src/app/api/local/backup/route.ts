import path from "path";
import type { NextRequest } from "next/server";

import { prisma } from "@/lib/prisma";
import { jsonError, jsonOk } from "@/lib/api-response";
import { checkLocalRequest, localGuardConfigFromEnv, LAUNCH_COOKIE } from "@/lib/local-guard";
import { runLocalBackup, sqlitePathFromUrl } from "@/lib/local-backup";

// Desktop app only: electron/main.js calls this every 6 hours and when quitting.
// Writes userData/backups/auto-<time>.db through SQLite's own VACUUM INTO (safe while
// the app has the library open), keeps 7 daily + 4 weekly, and copies new
// attachment files next to them.
export async function POST(request: NextRequest) {
  const guard = localGuardConfigFromEnv();
  const dbPath = sqlitePathFromUrl(process.env.DATABASE_URL);
  // Not the desktop app (hosted site, `npm run dev`, or no launch secret): no such route.
  if (!guard?.secret || !dbPath) return jsonError("Not found", 404);

  // Middleware runs this same check on every request; repeated here so the route
  // stays protected even if the middleware matcher ever changes.
  const check = checkLocalRequest(
    {
      host: request.headers.get("host"),
      origin: request.headers.get("origin"),
      secFetchSite: request.headers.get("sec-fetch-site"),
      method: request.method,
      launchCookie: request.cookies.get(LAUNCH_COOKIE)?.value ?? null,
    },
    guard,
  );
  if (!check.ok) return jsonError(check.reason, check.status);

  try {
    const result = await runLocalBackup({
      backupDir: process.env.LOCAL_BACKUP_DIR || path.join(path.dirname(dbPath), "backups"),
      attachmentsDir: process.env.ATTACHMENT_STORAGE_PATH || null,
      vacuumInto: async (target) => {
        await prisma.$executeRaw`VACUUM INTO ${target}`;
      },
    });
    return jsonOk({
      file: path.basename(result.file),
      bytes: result.bytes,
      removed: result.removed.length,
      copiedAttachments: result.copiedAttachments,
    });
  } catch (err) {
    console.error("Backup failed", err);
    return jsonError("Backup failed", 500);
  }
}
