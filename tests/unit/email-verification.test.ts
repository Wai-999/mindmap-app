import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// 3w-5c: confirming the address at sign-up, only where the server can send mail.
const db = {
  tokenFind: vi.fn(),
  tokenCreate: vi.fn(),
  tokenDeleteMany: vi.fn(),
  tokenDelete: vi.fn(),
  userUpdateMany: vi.fn(),
  userFind: vi.fn(),
};
vi.mock("@/lib/prisma", () => ({
  prisma: {
    verificationToken: {
      findUnique: (...a: unknown[]) => db.tokenFind(...a),
      create: (...a: unknown[]) => db.tokenCreate(...a),
      deleteMany: (...a: unknown[]) => db.tokenDeleteMany(...a),
      delete: (...a: unknown[]) => db.tokenDelete(...a),
    },
    user: {
      updateMany: (...a: unknown[]) => db.userUpdateMany(...a),
      findUnique: (...a: unknown[]) => db.userFind(...a),
    },
  },
}));
let mailConfigured = true;
const sendEmailConfirmation = vi.fn();
vi.mock("@/lib/email", () => ({
  isEmailConfigured: () => mailConfigured,
  sendEmailConfirmation: (...a: unknown[]) => sendEmailConfirmation(...a),
}));

const verification = await import("@/lib/email-verification");
const { consumePasswordResetToken } = await import("@/lib/password-reset");

const HOUR = 60 * 60 * 1000;
beforeEach(() => {
  Object.values(db).forEach((f) => f.mockReset());
  sendEmailConfirmation.mockReset();
  db.tokenDelete.mockResolvedValue({});
  mailConfigured = true;
});
afterEach(() => vi.unstubAllEnvs());

describe("who has to confirm", () => {
  it("only an unconfirmed address, and only where the server can send mail", () => {
    expect(verification.mustConfirmEmail({ emailVerified: null })).toBe(true);
    expect(verification.mustConfirmEmail({ emailVerified: new Date() })).toBe(false);
    mailConfigured = false; // the desktop app, a server without SMTP: as always
    expect(verification.mustConfirmEmail({ emailVerified: null })).toBe(false);
  });
});

describe("a confirmation link", () => {
  it("is a long random token for a day, under its own identifier; an earlier one stops working", async () => {
    const before = Date.now();
    const token = await verification.createEmailConfirmToken("kyaw@example.com");
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(db.tokenDeleteMany).toHaveBeenCalledWith({ where: { identifier: "verify-email:kyaw@example.com" } });
    const { data } = db.tokenCreate.mock.calls[0][0];
    expect(data).toMatchObject({ identifier: "verify-email:kyaw@example.com", token });
    expect(data.expires.getTime()).toBeGreaterThanOrEqual(before + 24 * HOUR - 1000);
    expect(data.expires.getTime()).toBeLessThanOrEqual(Date.now() + 24 * HOUR);
    expect(db.tokenDeleteMany.mock.invocationCallOrder[0]).toBeLessThan(db.tokenCreate.mock.invocationCallOrder[0]);
  });

  it("is sent as this server's /verify-email address", async () => {
    vi.stubEnv("NEXTAUTH_URL", "https://maps.example.com");
    await verification.sendConfirmationLink("kyaw@example.com");
    const token = db.tokenCreate.mock.calls[0][0].data.token;
    expect(sendEmailConfirmation).toHaveBeenCalledWith("kyaw@example.com", `https://maps.example.com/verify-email?token=${token}`);
  });
});

describe("opening the link", () => {
  const link = (over: Partial<{ identifier: string; expires: Date }> = {}) => ({
    identifier: "verify-email:kyaw@example.com",
    token: "t",
    expires: new Date(Date.now() + HOUR),
    ...over,
  });

  it("confirms the address it was sent to — only if not confirmed already — and isn't used up", async () => {
    db.tokenFind.mockResolvedValue(link());
    db.userUpdateMany.mockResolvedValue({ count: 1 });
    expect(await verification.confirmEmailWithToken("t")).toBe("kyaw@example.com");
    const { where, data } = db.userUpdateMany.mock.calls[0][0];
    expect(where).toEqual({ email: "kyaw@example.com", emailVerified: null });
    expect(data.emailVerified).toBeInstanceOf(Date);
    expect(db.tokenDelete).not.toHaveBeenCalled();
    expect(db.tokenDeleteMany).not.toHaveBeenCalled();
  });

  it("opened again (or after a mail scanner): still 'confirmed', nothing changed", async () => {
    db.tokenFind.mockResolvedValue(link());
    db.userUpdateMany.mockResolvedValue({ count: 0 });
    db.userFind.mockResolvedValue({ id: "u1" });
    expect(await verification.confirmEmailWithToken("t")).toBe("kyaw@example.com");
  });

  it("the account is gone: not confirmed", async () => {
    db.tokenFind.mockResolvedValue(link());
    db.userUpdateMany.mockResolvedValue({ count: 0 });
    db.userFind.mockResolvedValue(null);
    expect(await verification.confirmEmailWithToken("t")).toBeNull();
  });

  it("unknown, expired, or a password-reset link: nothing confirmed", async () => {
    db.tokenFind.mockResolvedValue(null);
    expect(await verification.confirmEmailWithToken("t")).toBeNull();
    db.tokenFind.mockResolvedValue(link({ expires: new Date(Date.now() - 1000) }));
    expect(await verification.confirmEmailWithToken("t")).toBeNull();
    db.tokenFind.mockResolvedValue(link({ identifier: "kyaw@example.com" })); // a reset link
    expect(await verification.confirmEmailWithToken("t")).toBeNull();
    expect(db.userUpdateMany).not.toHaveBeenCalled();
  });
});

describe("password reset and confirmation links stay apart", () => {
  it("a confirmation link can't set a password — and isn't used up by trying", async () => {
    db.tokenFind.mockResolvedValue({ identifier: "verify-email:kyaw@example.com", token: "t", expires: new Date(Date.now() + HOUR) });
    expect(await consumePasswordResetToken("t")).toBeNull();
    expect(db.tokenDelete).not.toHaveBeenCalled();
  });

  it("a reset link still works as before", async () => {
    db.tokenFind.mockResolvedValue({ identifier: "kyaw@example.com", token: "r", expires: new Date(Date.now() + HOUR) });
    expect(await consumePasswordResetToken("r")).toBe("kyaw@example.com");
    expect(db.tokenDelete).toHaveBeenCalledWith({ where: { token: "r" } });
  });
});
