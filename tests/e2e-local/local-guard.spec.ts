import { test, expect, request as playwrightRequest } from "@playwright/test";

import { LOCAL_PORT, LAUNCH_SECRET } from "../../playwright.local.config";

const ORIGIN = `http://127.0.0.1:${LOCAL_PORT}`;
const COOKIE = `mm_launch=${LAUNCH_SECRET}`;

async function client(extraHeaders: Record<string, string> = {}) {
  return playwrightRequest.newContext({ baseURL: ORIGIN, extraHTTPHeaders: extraHeaders });
}

test("the app's own window (same origin + launch cookie) can create and list maps", async () => {
  const app = await client({ Cookie: COOKIE, Origin: ORIGIN });
  const created = await app.post("/api/mindmaps", { data: { title: "Guard check" } });
  expect(created.status()).toBe(201);
  const list = await app.get("/api/mindmaps");
  expect(list.status()).toBe(200);
  expect(JSON.stringify(await list.json())).toContain("Guard check");
  await app.dispose();
});

test("a cross-site page's simple POST (text/plain, no cookie) is refused with 403", async () => {
  const evil = await client({ Origin: "https://evil.example", "Sec-Fetch-Site": "cross-site" });
  const res = await evil.post("/api/mindmaps", {
    headers: { "Content-Type": "text/plain" },
    data: JSON.stringify({ title: "Injected" }),
  });
  expect(res.status()).toBe(403);
  await evil.dispose();
});

test("a cross-site POST is refused even if it somehow carried the cookie", async () => {
  const evil = await client({ Origin: "https://evil.example", Cookie: COOKIE });
  const res = await evil.post("/api/mindmaps", { data: { title: "Injected" } });
  expect(res.status()).toBe(403);
  await evil.dispose();
});

test("a DNS-rebinding request (foreign Host header) is refused with 421", async () => {
  const rebind = await client({ Host: `attacker.example:${LOCAL_PORT}`, Cookie: COOKIE });
  const res = await rebind.get("/api/mindmaps");
  expect(res.status()).toBe(421);
  await rebind.dispose();
});

test("another local program without the launch cookie can't read the library", async () => {
  const other = await client();
  const res = await other.get("/api/mindmaps");
  expect(res.status()).toBe(403);
  const page = await other.get("/dashboard");
  expect(page.status()).toBe(403);
  await other.dispose();
});

test("nothing was created by the refused requests", async () => {
  const app = await client({ Cookie: COOKIE, Origin: ORIGIN });
  const body = JSON.stringify(await (await app.get("/api/mindmaps")).json());
  expect(body).not.toContain("Injected");
  await app.dispose();
});

test("security headers forbid framing by other sites", async () => {
  const app = await client({ Cookie: COOKIE });
  const res = await app.get("/dashboard");
  expect(res.headers()["content-security-policy"]).toContain("frame-ancestors 'self'");
  expect(res.headers()["x-frame-options"]).toBe("SAMEORIGIN");
  await app.dispose();
});
