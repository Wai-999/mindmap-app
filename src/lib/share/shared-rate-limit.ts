import { NextResponse } from "next/server";

import { checkRateLimit } from "@/lib/rate-limit";

// Share links are public: anyone holding one can call these routes without signing in,
// and an edit link can write to the database and add files. Each kind of request gets
// its own allowance per address, checked before any database work — enough that no one
// using a map reaches it, few enough that a script hammering a link is turned away
// cheaply (3w-5b). Per server process, like the sign-in limits (lib/rate-limit.ts).
export const SHARED_LIMITS = {
  // The map, its pictures (not cached on a share link), the link check: a class of 30 on
  // one network opening a map with 50 pictures at once is 1500.
  read: { limit: 3000, windowMs: 60_000 },
  // Saves and removals: only the room's saving tab saves, at most every 0.8 s.
  save: { limit: 300, windowMs: 60_000 },
  // New files (uploads and copies): they fill storage.
  upload: { limit: 100, windowMs: 10 * 60_000 },
} as const;

export type SharedRequestKind = keyof typeof SHARED_LIMITS;

/** 429 (with Retry-After) once this address has used its allowance; null to go on. */
export function limitSharedRequest(request: Request, kind: SharedRequestKind): NextResponse | null {
  const address = request.headers.get("x-forwarded-for") ?? "unknown";
  const { limit, windowMs } = SHARED_LIMITS[kind];
  const { allowed, retryAfterSeconds } = checkRateLimit(`shared-${kind}:${address}`, limit, windowMs);
  if (allowed) return null;
  const error =
    kind === "upload"
      ? "Too many files at once. Please wait a few minutes and try again."
      : "Too many requests. Please wait a moment and try again.";
  return NextResponse.json({ error }, { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } });
}
