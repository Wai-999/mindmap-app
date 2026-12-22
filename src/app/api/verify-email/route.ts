import type { NextRequest } from "next/server";

import { prisma } from "@/lib/prisma";
import { resendConfirmationSchema } from "@/lib/validations/auth";
import { jsonOk, jsonError, jsonValidationError, withKnownErrors } from "@/lib/api-response";
import { readJsonBody } from "@/lib/read-json";
import { rateLimit } from "@/lib/rate-limit";
import { isEmailConfigured } from "@/lib/email";
import { sendConfirmationLink } from "@/lib/email-verification";

// 3w-5c: "Send the link again" — from the check-your-inbox screen or a refused sign-in.
export const POST = withKnownErrors(async function POST(request: NextRequest) {
  const ip = request.headers.get("x-forwarded-for") ?? "unknown";
  if (!rateLimit(`confirm-email:${ip}`, 10, 15 * 60 * 1000)) {
    return jsonError("Too many attempts. Please try again later.", 429);
  }

  const read = await readJsonBody(request);
  if (!read.ok) return read.response;
  const parsed = resendConfirmationSchema.safeParse(read.body);
  if (!parsed.success) return jsonValidationError(parsed.error);
  const { email } = parsed.data;

  // Per address too, so one person's inbox can't be flooded from many places.
  if (isEmailConfigured() && rateLimit(`confirm-email-address:${email}`, 3, 15 * 60 * 1000)) {
    const user = await prisma.user.findUnique({ where: { email }, select: { password: true, emailVerified: true } });
    if (user?.password && user.emailVerified === null) {
      await sendConfirmationLink(email).catch((error: unknown) => console.error("[verify-email] link not sent:", error));
    }
  }

  // The same answer whatever the case: this must never tell who has an account.
  return jsonOk({ ok: true });
});
