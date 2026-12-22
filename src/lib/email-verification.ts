import { randomBytes } from "node:crypto";

import { prisma } from "@/lib/prisma";
import { isEmailConfigured, sendEmailConfirmation } from "@/lib/email";

// 3w-5c: confirming the address at sign-up — only where the server can send mail. Without
// mail (the desktop app, a server with no SMTP) sign-up works as it always has.
//
// The links live in Auth.js's VerificationToken table beside password-reset links, kept
// apart by their identifier: "verify-email:<address>" here, the bare address for a reset.
export const CONFIRM_PREFIX = "verify-email:";
const CONFIRM_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // a day: sign-up mail is often read later

export function isConfirmIdentifier(identifier: string): boolean {
  return identifier.startsWith(CONFIRM_PREFIX);
}

/** Whether this account has to confirm its address before it can sign in. */
export function mustConfirmEmail(user: { emailVerified: Date | null }): boolean {
  return isEmailConfigured() && user.emailVerified === null;
}

/** A new confirmation link's token; an earlier, unused link for the address stops working. */
export async function createEmailConfirmToken(email: string): Promise<string> {
  const identifier = CONFIRM_PREFIX + email;
  const token = randomBytes(32).toString("hex");
  await prisma.verificationToken.deleteMany({ where: { identifier } });
  await prisma.verificationToken.create({
    data: { identifier, token, expires: new Date(Date.now() + CONFIRM_TOKEN_TTL_MS) },
  });
  return token;
}

/** Makes a link and sends it. */
export async function sendConfirmationLink(email: string): Promise<void> {
  const token = await createEmailConfirmToken(email);
  const url = `${process.env.NEXTAUTH_URL ?? "http://localhost:3000"}/verify-email?token=${token}`;
  await sendEmailConfirmation(email, url);
}

/**
 * Confirms the address a link was sent to; returns it, or null for a link that's unknown,
 * expired, of another kind, or for an account that's gone. Not used up by opening: mail
 * scanners often open links before the person does, and the person's own click must then
 * still say "confirmed". Opening it again changes nothing.
 */
export async function confirmEmailWithToken(token: string): Promise<string | null> {
  const record = await prisma.verificationToken.findUnique({ where: { token } });
  if (!record || !isConfirmIdentifier(record.identifier) || record.expires < new Date()) return null;
  const email = record.identifier.slice(CONFIRM_PREFIX.length);
  const { count } = await prisma.user.updateMany({
    where: { email, emailVerified: null },
    data: { emailVerified: new Date() },
  });
  if (count > 0) return email;
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  return user ? email : null; // confirmed before
}
