import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

// 3w-5c on screen: check your inbox, confirm first, send the link again, the link's page.
const push = vi.fn();
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }), useSearchParams: () => search }));
const signIn = vi.fn();
vi.mock("next-auth/react", () => ({ signIn: (...a: unknown[]) => signIn(...a) }));
const confirmEmailWithToken = vi.fn();
vi.mock("@/lib/email-verification", () => ({ confirmEmailWithToken: (...a: unknown[]) => confirmEmailWithToken(...a) }));

const { RegisterForm } = await import("@/components/auth/register-form");
const { LoginForm } = await import("@/components/auth/login-form");
const { ResendConfirmation } = await import("@/components/auth/resend-confirmation");
const VerifyEmailPage = (await import("@/app/(auth)/verify-email/page")).default;

const fetchMock = vi.fn();
const answer = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });
beforeEach(() => {
  push.mockReset();
  signIn.mockReset();
  confirmEmailWithToken.mockReset();
  fetchMock.mockReset();
  search = new URLSearchParams();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function fill(fields: Record<string, string>) {
  for (const [label, value] of Object.entries(fields)) fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe("sign-up", () => {
  it("where the server asks: 'Check your inbox' with the address, no sign-in attempted", async () => {
    fetchMock.mockResolvedValueOnce(answer(201, { id: "u1", email: "kyaw@example.com", confirmEmail: true }));
    render(<RegisterForm />);
    fill({ Name: "ကျော် Kyaw", Email: "Kyaw@Example.com", Password: "long-enough" });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("Check your inbox")).toBeTruthy();
    expect(screen.getByText("kyaw@example.com")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send the link again" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to sign in" }).getAttribute("href")).toBe("/login");
    expect(signIn).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("otherwise: signed in and on to the dashboard, as before", async () => {
    fetchMock.mockResolvedValueOnce(answer(201, { id: "u1", email: "kyaw@example.com" }));
    signIn.mockResolvedValue({ ok: true });
    render(<RegisterForm />);
    fill({ Name: "Kyaw", Email: "kyaw@example.com", Password: "long-enough" });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard"));
    expect(screen.queryByText("Check your inbox")).toBeNull();
  });
});

describe("sign-in", () => {
  it("the right password, not confirmed yet: says so, with the address and a way to get a new link", async () => {
    signIn.mockResolvedValue({ error: "CredentialsSignin", code: "email_not_confirmed", ok: false });
    render(<LoginForm />);
    fill({ Email: "kyaw@example.com", Password: "long-enough" });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText(/Confirm your email first/)).toBeTruthy();
    expect(screen.getByText("kyaw@example.com")).toBeTruthy();
    expect(screen.queryByText("Invalid email or password.")).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it("a wrong password: as before, and nothing about confirming", async () => {
    signIn.mockResolvedValue({ error: "CredentialsSignin", code: "credentials", ok: false });
    render(<LoginForm />);
    fill({ Email: "kyaw@example.com", Password: "wrong" });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Invalid email or password.")).toBeTruthy();
    expect(screen.queryByText(/Confirm your email first/)).toBeNull();
  });

  it("back from the link: 'Email confirmed'", () => {
    search = new URLSearchParams("confirmed=1");
    render(<LoginForm />);
    expect(screen.getByText("Email confirmed. Sign in to continue.")).toBeTruthy();
  });
});

describe("send the link again", () => {
  it.each([
    [200, "A new link is on its way. If it isn't in your inbox, look in spam."],
    [429, "Too many attempts. Please try again later."],
    [500, "Couldn't send it. Please try again."],
  ])("answered %i: says so", async (status, said) => {
    fetchMock.mockResolvedValueOnce(answer(status, {}));
    render(<ResendConfirmation email="kyaw@example.com" />);
    fireEvent.click(screen.getByRole("button", { name: "Send the link again" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe(said));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/verify-email");
    expect(JSON.parse(init.body)).toEqual({ email: "kyaw@example.com" });
  });

  it("offline: says it couldn't", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    render(<ResendConfirmation email="kyaw@example.com" />);
    fireEvent.click(screen.getByRole("button", { name: "Send the link again" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Couldn't send it. Please try again."));
  });
});

describe("the link's page", () => {
  const open = async (token?: string | string[]) => render(await VerifyEmailPage({ searchParams: Promise.resolve({ token }) }));

  it("confirmed: says which address, and leads to sign-in", async () => {
    confirmEmailWithToken.mockResolvedValue("kyaw@example.com");
    await open("t");
    expect(confirmEmailWithToken).toHaveBeenCalledWith("t");
    expect(screen.getByText("Email confirmed")).toBeTruthy();
    expect(screen.getByText("kyaw@example.com")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/login?confirmed=1");
  });

  it("expired or broken: says so, and how to get a new one", async () => {
    confirmEmailWithToken.mockResolvedValue(null);
    await open("t");
    expect(screen.getByText("This link didn't work")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to sign in" }).getAttribute("href")).toBe("/login");
  });

  it("no token, or two: not even looked up", async () => {
    await open(undefined);
    cleanup();
    await open(["a", "b"]);
    expect(confirmEmailWithToken).not.toHaveBeenCalled();
    expect(screen.getByText("This link didn't work")).toBeTruthy();
  });
});
