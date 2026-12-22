import { jsonError } from "@/lib/api-response";

/** The request says its body is JSON: application/json, with or without a charset. */
export function isJsonRequest(request: Request): boolean {
  const type = request.headers.get("content-type");
  return type !== null && type.split(";")[0].trim().toLowerCase() === "application/json";
}

export type JsonBody = { ok: true; body: unknown } | { ok: false; response: Response };

/**
 * Reads a request's JSON body (2b-18). Only a body sent as application/json is read:
 * another site's page can post a form (text/plain, form-encoded, multipart) here, but
 * it can't send application/json without the browser first asking this server, which
 * never agrees — so a write that needs JSON can't be forged from elsewhere. Every
 * caller in the app sends it, the desktop unload beacon included (checked on Electron).
 *
 * Any other type → 415. Malformed or empty JSON reads as `null`, for the route's own
 * validation to answer as before.
 */
export async function readJsonBody(request: Request): Promise<JsonBody> {
  if (!isJsonRequest(request)) {
    return { ok: false, response: jsonError("Send the body as JSON (Content-Type: application/json)", 415) };
  }
  try {
    return { ok: true, body: await request.json() };
  } catch {
    return { ok: true, body: null };
  }
}
