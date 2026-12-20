import NextAuth from "next-auth";
import { NextResponse, type NextRequest } from "next/server";
import { authConfig } from "@/lib/auth.config";
import { checkLocalRequest, localGuardConfigFromEnv, LAUNCH_COOKIE } from "@/lib/local-guard";

const nextAuthMiddleware = NextAuth(authConfig).auth;

// LOCAL_NO_AUTH (set only by electron/main.js's spawned local server) auto-logs
// every request into a single local user — see src/lib/auth.ts. There's no session
// cookie to check there; instead every request must pass the local-server guard
// (Host / Origin / per-launch cookie — see src/lib/local-guard.ts), so web pages in
// the user's normal browser can't drive the auto-logged-in server.
const localGuard = localGuardConfigFromEnv();

const PROTECTED_PREFIXES = ["/dashboard", "/mindmap"];

export default async function middleware(request: NextRequest, event: unknown) {
  if (localGuard) {
    const result = checkLocalRequest(
      {
        host: request.headers.get("host"),
        origin: request.headers.get("origin"),
        secFetchSite: request.headers.get("sec-fetch-site"),
        method: request.method,
        launchCookie: request.cookies.get(LAUNCH_COOKIE)?.value ?? null,
      },
      localGuard,
    );
    if (!result.ok) return new NextResponse(result.reason, { status: result.status });
    return NextResponse.next();
  }

  // Hosted deployment / `npm run dev`: exactly the previous behaviour — the Auth.js
  // session middleware, only on the signed-in areas.
  const { pathname } = request.nextUrl;
  if (PROTECTED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
    return (nextAuthMiddleware as unknown as (req: NextRequest, ev: unknown) => Promise<Response>)(request, event);
  }
  return NextResponse.next();
}

export const config = {
  // Node.js runtime (stable in Next 15.5): the guard uses node:crypto's
  // timingSafeEqual and must see every request in the desktop build, not just pages.
  runtime: "nodejs",
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
