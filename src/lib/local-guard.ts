import { timingSafeEqual } from "node:crypto";

// Guards the desktop app's local server (LOCAL_NO_AUTH — see src/lib/auth.ts).
//
// Binding to 127.0.0.1 only stops *other machines*. It does not stop a web page open
// in the user's own browser from sending requests to 127.0.0.1:<port>: a "simple"
// cross-site POST (text/plain body, no preflight) reaches the route handlers, which
// parse the body as JSON and act as the auto-logged-in local user. A DNS-rebinding
// page can even read responses. These checks close that:
//   • Host must be the loopback origin itself  → blocks DNS rebinding (421)
//   • unsafe methods need a same-origin Origin, or same-origin Fetch Metadata → blocks CSRF (403)
//   • a per-launch secret cookie that only the app's own window holds → blocks every
//     other client on the machine, including the user's normal browser (403)

export interface LocalRequestInfo {
  host: string | null;
  origin: string | null;
  secFetchSite: string | null;
  method: string;
  launchCookie: string | null;
}

export interface LocalGuardConfig {
  allowedHosts: string[];
  allowedOrigins: string[];
  /** Per-launch secret the Electron window holds as the mm_launch cookie. Unset → not checked (dev). */
  secret?: string | null;
}

export type LocalGuardResult = { ok: true } | { ok: false; status: 403 | 421; reason: string };

export const LAUNCH_COOKIE = "mm_launch";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function checkLocalRequest(req: LocalRequestInfo, cfg: LocalGuardConfig): LocalGuardResult {
  const host = (req.host ?? "").toLowerCase();
  if (!cfg.allowedHosts.includes(host)) {
    return { ok: false, status: 421, reason: "Unexpected Host header" };
  }

  if (!SAFE_METHODS.has(req.method.toUpperCase())) {
    if (req.origin !== null) {
      // "null" is what sandboxed iframes / file: pages send — never our own window.
      if (req.origin === "null" || !cfg.allowedOrigins.includes(req.origin.toLowerCase())) {
        return { ok: false, status: 403, reason: "Cross-origin request" };
      }
    } else {
      const site = req.secFetchSite;
      if (site !== "same-origin" && site !== "none") {
        return { ok: false, status: 403, reason: "Request without a same-origin signal" };
      }
    }
  }

  if (cfg.secret) {
    if (!req.launchCookie || !safeEqual(req.launchCookie, cfg.secret)) {
      return { ok: false, status: 403, reason: "Missing launch credential" };
    }
  }

  return { ok: true };
}

/**
 * The guard configuration for this process, or null when the guard doesn't apply
 * (hosted deployment and `npm run dev`, which keep real accounts).
 */
export function localGuardConfigFromEnv(env: NodeJS.ProcessEnv = process.env): LocalGuardConfig | null {
  if (env.LOCAL_NO_AUTH !== "true") return null;
  const port = env.PORT ?? "";
  const allowedHosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  const allowedOrigins = allowedHosts.map((h) => `http://${h}`);
  if (env.LOCAL_ORIGIN) allowedOrigins.push(env.LOCAL_ORIGIN.toLowerCase());
  return { allowedHosts, allowedOrigins, secret: env.LOCAL_LAUNCH_SECRET || null };
}
