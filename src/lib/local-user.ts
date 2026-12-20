import type { PrismaClient, User } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { encodeContent } from "@/lib/mindmap/content-codec";
import { buildWelcomeContent, WELCOME_MAP_TITLE } from "@/lib/mindmap/templates";

export const LOCAL_USER_EMAIL = "local@mindmap.app";

/**
 * The desktop build's single user, created on first launch. Runs on every request
 * (see auth()), so the common path is one lookup.
 *
 * Only a brand-new user gets the welcome map, the same one a web registration gets.
 * Someone who already has the app never gets one added. The user and the map are
 * one nested write, so a crash can't leave a user without one (which no later
 * launch would fix). If two first requests race, the loser's create hits the
 * unique email; it returns the winner's user, and the winner made the one map.
 */
export async function ensureLocalUser(db: Pick<PrismaClient, "user"> = prisma): Promise<User> {
  const existing = await db.user.findUnique({ where: { email: LOCAL_USER_EMAIL } });
  if (existing) return existing;
  try {
    return await db.user.create({
      data: {
        email: LOCAL_USER_EMAIL,
        name: "You",
        mindmaps: {
          create: { title: WELCOME_MAP_TITLE, content: encodeContent(buildWelcomeContent()) },
        },
      },
    });
  } catch (err) {
    const winner = await db.user.findUnique({ where: { email: LOCAL_USER_EMAIL } });
    if (winner) return winner;
    throw err;
  }
}
