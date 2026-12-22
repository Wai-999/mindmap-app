import { CredentialsSignin } from "next-auth";

import { prisma } from "@/lib/prisma";
import { verifyPassword } from "@/lib/password";
import { loginSchema } from "@/lib/validations/auth";
import { rateLimit } from "@/lib/rate-limit";
import { mustConfirmEmail } from "@/lib/email-verification";
import { EMAIL_NOT_CONFIRMED } from "@/lib/auth-codes";

/** The right password, for an address not confirmed yet (3w-5c). */
export class EmailNotConfirmed extends CredentialsSignin {
  code = EMAIL_NOT_CONFIRMED;
}

// The email + password sign-in (lib/auth.ts's Credentials provider), on its own so it
// can be tested without starting Auth.js.
export async function authorizeCredentials(credentials: Partial<Record<string, unknown>>) {
  const parsed = loginSchema.safeParse(credentials);
  if (!parsed.success) return null;

  // Keyed by email rather than IP — the Credentials provider's authorize()
  // doesn't reliably expose the request in a way worth depending on, and
  // per-email limiting already stops brute-forcing one account's password.
  if (!rateLimit(`login:${parsed.data.email}`, 10, 15 * 60 * 1000)) {
    return null;
  }

  const user = await prisma.user.findUnique({
    where: { email: parsed.data.email },
  });
  if (!user?.password) return null;

  const isValid = await verifyPassword(parsed.data.password, user.password);
  if (!isValid) return null;

  // Only after the password: a wrong one says nothing about whether the address is
  // confirmed, or registered at all.
  if (mustConfirmEmail(user)) throw new EmailNotConfirmed();

  return { id: user.id, email: user.email, name: user.name };
}
