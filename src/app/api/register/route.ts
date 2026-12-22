import type { NextRequest } from "next/server";

import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/password";
import { registerSchema } from "@/lib/validations/auth";
import { jsonOk, jsonError, jsonValidationError, withKnownErrors } from "@/lib/api-response";
import { readJsonBody } from "@/lib/read-json";
import { rateLimit } from "@/lib/rate-limit";
import { encodeContent } from "@/lib/mindmap/content-codec";
import { buildWelcomeContent, WELCOME_MAP_TITLE } from "@/lib/mindmap/templates";
import { isEmailConfigured } from "@/lib/email";
import { sendConfirmationLink } from "@/lib/email-verification";

// What this route says when the database reports a race (3w-5a — api-response.ts).
const known = { conflict: "An account with this email already exists." };

export const POST = withKnownErrors(async function POST(request: NextRequest) {
  const ip = request.headers.get("x-forwarded-for") ?? "unknown";
  if (!rateLimit(`register:${ip}`, 10, 15 * 60 * 1000)) {
    return jsonError("Too many attempts. Please try again later.", 429);
  }

  const read = await readJsonBody(request);
  if (!read.ok) return read.response;
  const body = read.body;
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return jsonValidationError(parsed.error);
  }

  const { name, email, password } = parsed.data;

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return jsonError("An account with this email already exists.", 409);
  }

  const passwordHash = await hashPassword(password);
  const user = await prisma.user.create({
    data: { name, email, password: passwordHash },
    select: { id: true, email: true },
  });

  await prisma.mindmap.create({
    data: {
      title: WELCOME_MAP_TITLE,
      content: encodeContent(buildWelcomeContent()),
      ownerId: user.id,
    },
  });

  // 3w-5c: where the server can send mail, the address is confirmed before the first
  // sign-in. A link that fails to go out doesn't undo the account: "Send the link again".
  const confirmEmail = isEmailConfigured();
  if (confirmEmail) {
    await sendConfirmationLink(email).catch((error: unknown) => console.error("[register] confirmation email not sent:", error));
  }

  return jsonOk({ ...user, ...(confirmEmail ? { confirmEmail: true } : {}) }, 201);
}, known);
