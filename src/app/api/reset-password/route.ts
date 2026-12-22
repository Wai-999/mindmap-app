import type { NextRequest } from "next/server";

import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/password";
import { resetPasswordSchema } from "@/lib/validations/auth";
import { jsonOk, jsonError, jsonValidationError, withKnownErrors } from "@/lib/api-response";
import { readJsonBody } from "@/lib/read-json";
import { rateLimit } from "@/lib/rate-limit";
import { consumePasswordResetToken } from "@/lib/password-reset";

// What this route says when the database reports a race (3w-5a — api-response.ts).
const known = { notFound: "This reset link is invalid or has expired." };

export const POST = withKnownErrors(async function POST(request: NextRequest) {
  const read = await readJsonBody(request);
  if (!read.ok) return read.response;
  const body = read.body;
  const parsed = resetPasswordSchema.safeParse(body);
  if (!parsed.success) return jsonValidationError(parsed.error);

  const { token, password } = parsed.data;
  if (!rateLimit(`reset-password:${token}`, 10, 15 * 60 * 1000)) {
    return jsonError("Too many attempts. Please try again later.", 429);
  }

  const email = await consumePasswordResetToken(token);
  if (!email) return jsonError("This reset link is invalid or has expired.", 400);

  const passwordHash = await hashPassword(password);
  await prisma.user.update({ where: { email }, data: { password: passwordHash } });
  // The reset link reached this address, so it's confirmed too (3w-5c) — the way back in
  // for someone who never opened their sign-up link.
  await prisma.user.updateMany({ where: { email, emailVerified: null }, data: { emailVerified: new Date() } });

  return jsonOk({ ok: true });
}, known);
