import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import type { ZodError } from "zod";

export function jsonOk<T>(data: T, status = 200) {
  return NextResponse.json(data, { status });
}

export function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

// Carries the server's current state alongside the error so the client can offer a
// meaningful "reload to see the latest version" action instead of a bare failure.
export function jsonConflict(message: string, data: Record<string, unknown>) {
  return NextResponse.json({ error: message, ...data }, { status: 409 });
}

export function jsonValidationError(error: ZodError) {
  return NextResponse.json(
    { error: "validation_error", issues: error.flatten() },
    { status: 400 },
  );
}

/** What a route says when the database reports a clash or something gone (3w-5a). */
export interface KnownErrorMessages {
  /** P2002: a unique value was taken in the meantime (two tabs, a double click). */
  conflict?: string;
  /** P2025: the row to change or delete was gone (deleted in another tab). */
  notFound?: string;
  /** P2003: what it belongs to was gone (a map deleted while a file was added). Default: notFound. */
  parentGone?: string;
}

/**
 * The answer for one of Prisma's known errors that a race can cause — or null for any other
 * error, which stays a real failure (500, logged). Check and write are two steps, so another
 * request can always land in between; without this, the loser of the race got a bare 500.
 */
export function knownErrorResponse(error: unknown, messages: KnownErrorMessages = {}): NextResponse | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return null;
  const notFound = messages.notFound ?? "Not found";
  switch (error.code) {
    case "P2002":
      return jsonError(messages.conflict ?? "That was just changed somewhere else. Please try again.", 409);
    case "P2025":
      return jsonError(notFound, 404);
    case "P2003":
      return jsonError(messages.parentGone ?? notFound, 404);
    default:
      return null;
  }
}

/** A route handler that answers Prisma's known race errors (above) instead of failing with 500. */
export function withKnownErrors<A extends unknown[]>(
  handler: (...args: A) => Promise<Response>,
  messages?: KnownErrorMessages,
): (...args: A) => Promise<Response> {
  return async (...args) => {
    try {
      return await handler(...args);
    } catch (error) {
      const response = knownErrorResponse(error, messages);
      if (!response) throw error;
      return response;
    }
  };
}
