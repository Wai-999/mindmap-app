import { describe, it, expect, vi, beforeEach } from "vitest";

// The email + password sign-in, and 3w-5c's "confirm your email first".
const findUser = vi.fn();
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: (...a: unknown[]) => findUser(...a) } } }));
vi.mock("@/lib/password", () => ({ verifyPassword: async (plain: string, hash: string) => hash === `hash:${plain}` }));
let allowed = true;
vi.mock("@/lib/rate-limit", () => ({ rateLimit: () => allowed }));
let mailConfigured = true;
vi.mock("@/lib/email", () => ({ isEmailConfigured: () => mailConfigured, sendEmailConfirmation: vi.fn() }));
// next-auth's own entry can't load outside Next (its import of "next/server"); this stands
// in for Auth.js's CredentialsSignin. That a refusal's code really reaches the sign-in form
// is shown in a browser (TEST_RESULTS 3w-5c).
vi.mock("next-auth", () => ({
  CredentialsSignin: class CredentialsSignin extends Error {
    code = "credentials";
  },
}));

const { authorizeCredentials, EmailNotConfirmed } = await import("@/lib/credentials");
const { CredentialsSignin } = await import("next-auth");

const account = (emailVerified: Date | null) => ({ id: "u1", email: "kyaw@example.com", name: "ကျော် Kyaw", password: "hash:right-pass", emailVerified });
const signIn = (password = "right-pass") => authorizeCredentials({ email: " Kyaw@Example.com ", password });

describe("authorizeCredentials", () => {
  beforeEach(() => {
    findUser.mockReset();
    allowed = true;
    mailConfigured = true;
  });

  it("a confirmed account with the right password signs in", async () => {
    findUser.mockResolvedValue(account(new Date("2026-01-01")));
    expect(await signIn()).toEqual({ id: "u1", email: "kyaw@example.com", name: "ကျော် Kyaw" });
    expect(findUser).toHaveBeenCalledWith({ where: { email: "kyaw@example.com" } });
  });

  it("not confirmed yet, right password: refused with a code the sign-in form understands", async () => {
    findUser.mockResolvedValue(account(null));
    const refusal = await signIn().catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(EmailNotConfirmed);
    expect(refusal).toBeInstanceOf(CredentialsSignin); // what Auth.js passes on to the form
    expect((refusal as { code: string }).code).toBe("email_not_confirmed");
  });

  it("not confirmed, wrong password: just a wrong password — nothing about the address", async () => {
    findUser.mockResolvedValue(account(null));
    expect(await signIn("wrong-pass")).toBeNull();
  });

  it("where the server can't send mail, nobody is asked to confirm", async () => {
    mailConfigured = false;
    findUser.mockResolvedValue(account(null));
    expect(await signIn()).toMatchObject({ id: "u1" });
  });

  it("unknown address, no password set, bad input, too many tries: refused as before", async () => {
    findUser.mockResolvedValue(null);
    expect(await signIn()).toBeNull();
    findUser.mockResolvedValue({ ...account(null), password: null });
    expect(await signIn()).toBeNull();
    expect(await authorizeCredentials({ email: "not an address", password: "x" })).toBeNull();
    allowed = false;
    findUser.mockResolvedValue(account(new Date()));
    expect(await signIn()).toBeNull();
  });
});
