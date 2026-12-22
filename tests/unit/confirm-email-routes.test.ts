import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";

// 3w-5c through the real route handlers: sign-up, "send the link again", password reset.
const db = {
  userFind: vi.fn(),
  userCreate: vi.fn(),
  userUpdate: vi.fn(),
  userUpdateMany: vi.fn(),
  mindmapCreate: vi.fn(),
};
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: (...a: unknown[]) => db.userFind(...a),
      create: (...a: unknown[]) => db.userCreate(...a),
      update: (...a: unknown[]) => db.userUpdate(...a),
      updateMany: (...a: unknown[]) => db.userUpdateMany(...a),
    },
    mindmap: { create: (...a: unknown[]) => db.mindmapCreate(...a) },
  },
}));
vi.mock("@/lib/password", () => ({ hashPassword: async (p: string) => `hash:${p}` }));
const refuse = new Set<string>(); // rate-limit key prefixes that say no
vi.mock("@/lib/rate-limit", () => ({ rateLimit: (key: string) => ![...refuse].some((p) => key.startsWith(p)) }));
let mailConfigured = true;
vi.mock("@/lib/email", () => ({ isEmailConfigured: () => mailConfigured }));
const sendConfirmationLink = vi.fn();
vi.mock("@/lib/email-verification", () => ({ sendConfirmationLink: (...a: unknown[]) => sendConfirmationLink(...a) }));
const consumePasswordResetToken = vi.fn();
vi.mock("@/lib/password-reset", () => ({ consumePasswordResetToken: (...a: unknown[]) => consumePasswordResetToken(...a) }));

const register = (await import("@/app/api/register/route")).POST;
const resend = (await import("@/app/api/verify-email/route")).POST;
const reset = (await import("@/app/api/reset-password/route")).POST;

const post = (body: unknown) =>
  new Request("http://localhost/api/x", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "1.1.1.1" },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
const signUp = { name: "ကျော် Kyaw", email: "Kyaw@Example.com", password: "long-enough" };

beforeEach(() => {
  Object.values(db).forEach((f) => f.mockReset());
  sendConfirmationLink.mockReset().mockResolvedValue(undefined);
  consumePasswordResetToken.mockReset();
  refuse.clear();
  mailConfigured = true;
  db.userCreate.mockResolvedValue({ id: "u1", email: "kyaw@example.com" });
  db.userUpdateMany.mockResolvedValue({ count: 1 });
});

describe("sign-up", () => {
  it("where the server can send mail: the account and its welcome map are made, a link goes out, the page is told to say so", async () => {
    db.userFind.mockResolvedValue(null);
    const res = await register(post(signUp));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: "u1", email: "kyaw@example.com", confirmEmail: true });
    expect(db.mindmapCreate).toHaveBeenCalledTimes(1);
    expect(sendConfirmationLink).toHaveBeenCalledWith("kyaw@example.com");
    expect(db.userCreate.mock.calls[0][0].data).not.toHaveProperty("emailVerified"); // not confirmed yet
  });

  it("the link fails to go out: the account still stands (the person can ask again)", async () => {
    db.userFind.mockResolvedValue(null);
    sendConfirmationLink.mockRejectedValue(new Error("SMTP down"));
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await register(post(signUp));
    quiet.mockRestore();
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ confirmEmail: true });
  });

  it("without mail: exactly as before — no link, nothing to confirm", async () => {
    mailConfigured = false;
    db.userFind.mockResolvedValue(null);
    const res = await register(post(signUp));
    expect(await res.json()).toEqual({ id: "u1", email: "kyaw@example.com" });
    expect(sendConfirmationLink).not.toHaveBeenCalled();
  });
});

describe("send the link again", () => {
  it("an account waiting to be confirmed gets a new link", async () => {
    db.userFind.mockResolvedValue({ password: "hash", emailVerified: null });
    const res = await resend(post({ email: " Kyaw@Example.com " }));
    expect(await res.json()).toEqual({ ok: true });
    expect(sendConfirmationLink).toHaveBeenCalledWith("kyaw@example.com");
  });

  it("no account, already confirmed, no password, or no mail: the same answer, and nothing sent", async () => {
    const cases: [unknown, boolean][] = [
      [null, true],
      [{ password: "hash", emailVerified: new Date() }, true],
      [{ password: null, emailVerified: null }, true],
      [{ password: "hash", emailVerified: null }, false],
    ];
    for (const [user, mail] of cases) {
      mailConfigured = mail;
      db.userFind.mockResolvedValue(user);
      const res = await resend(post({ email: "kyaw@example.com" }));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
    }
    expect(sendConfirmationLink).not.toHaveBeenCalled();
  });

  it("the address's own limit: the same answer, nothing sent; a failed send: the same answer", async () => {
    db.userFind.mockResolvedValue({ password: "hash", emailVerified: null });
    refuse.add("confirm-email-address:");
    expect(await (await resend(post({ email: "kyaw@example.com" }))).json()).toEqual({ ok: true });
    expect(sendConfirmationLink).not.toHaveBeenCalled();
    refuse.clear();
    sendConfirmationLink.mockRejectedValue(new Error("SMTP down"));
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await resend(post({ email: "kyaw@example.com" }));
    quiet.mockRestore();
    expect(res.status).toBe(200);
  });

  it("too many from one place: 429; not an address: 400", async () => {
    refuse.add("confirm-email:");
    expect((await resend(post({ email: "kyaw@example.com" }))).status).toBe(429);
    refuse.clear();
    expect((await resend(post({ email: "nope" }))).status).toBe(400);
    expect(db.userFind).not.toHaveBeenCalled();
  });
});

describe("password reset", () => {
  it("the reset link reached the address: it's confirmed too, if it wasn't", async () => {
    consumePasswordResetToken.mockResolvedValue("kyaw@example.com");
    const res = await reset(post({ token: "r", password: "new-long-pass" }));
    expect(res.status).toBe(200);
    expect(db.userUpdate).toHaveBeenCalledWith({ where: { email: "kyaw@example.com" }, data: { password: "hash:new-long-pass" } });
    const { where, data } = db.userUpdateMany.mock.calls[0][0];
    expect(where).toEqual({ email: "kyaw@example.com", emailVerified: null });
    expect(data.emailVerified).toBeInstanceOf(Date);
  });

  it("an invalid link changes nothing", async () => {
    consumePasswordResetToken.mockResolvedValue(null);
    expect((await reset(post({ token: "x", password: "new-long-pass" }))).status).toBe(400);
    expect(db.userUpdateMany).not.toHaveBeenCalled();
  });
});
