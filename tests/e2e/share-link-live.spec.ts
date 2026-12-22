import { test, expect, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { uniqueEmail, TEST_PASSWORD } from "./fixtures";

// 3w-3, against the real Liveblocks cloud. Before: turning a link off reached only new
// visits — someone with the map open kept seeing and making changes; and if their tab
// was the room's saving tab, the owner's own edits stopped reaching the database while
// the owner's tab said "Saved". One owner for all three steps (sign-ups are rate-limited).

async function addIdea(page: Page, text: string) {
  await page.getByText("Main Idea").first().click();
  await page.keyboard.press("Tab");
  await expect(page.locator('[contenteditable="true"]')).toBeFocused();
  await page.keyboard.type(text);
  await page.locator(".react-flow__pane").click({ position: { x: 40, y: 40 } });
}

async function expectSaved(request: APIRequestContext, id: string, text: string) {
  await expect
    .poll(async () => JSON.stringify(await (await request.get(`/api/mindmaps/${id}`)).json()), { timeout: 20_000 })
    .toContain(text);
}

async function sharedMap(request: APIRequestContext, title: string) {
  const { id } = await (await request.post("/api/mindmaps", { data: { title } })).json();
  const link = await (await request.post(`/api/mindmaps/${id}/share`, { data: { permission: "EDIT" } })).json();
  return { id, link: link as { id: string; token: string } };
}

async function visit(browser: Browser, token: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`/shared/${token}`);
  await expect(page.getByText("Main Idea")).toBeVisible();
  return { context, page };
}

test("a visitor with the map open follows their link: turned off, made view-only — and the owner's edits keep saving", async ({ browser }) => {
  test.setTimeout(240_000);
  const owner = await browser.newContext();
  const dashboard = await owner.newPage();
  await dashboard.goto("/register");
  await dashboard.getByLabel("Name").fill("Live Link Owner");
  await dashboard.getByLabel("Email").fill(uniqueEmail("share-live"));
  await dashboard.getByLabel("Password").fill(TEST_PASSWORD);
  await dashboard.getByRole("button", { name: "Create account" }).click();
  await expect(dashboard).toHaveURL(/\/dashboard$/);
  const { request } = owner;

  await test.step("turned off: the open page turns into 'This link has expired' and leaves the room", async () => {
    const { id, link } = await sharedMap(request, "ခရီး Trip");
    const mine = await owner.newPage();
    await mine.goto(`/mindmap/${id}`);
    const guest = await visit(browser, link.token);
    await expect(mine.locator('[title^="Guest"]').first()).toBeVisible({ timeout: 15_000 });

    expect((await request.patch(`/api/mindmaps/${id}/share/${link.id}`, { data: { revoke: true } })).status()).toBe(200);
    await expect(guest.page.getByText("This link has expired")).toBeVisible({ timeout: 15_000 });
    await expect(mine.locator('[title^="Guest"]')).toHaveCount(0, { timeout: 15_000 });
    await guest.context.close();
    await mine.close();
  });

  await test.step("made view-only: the open page turns view-only, still live", async () => {
    const { id, link } = await sharedMap(request, "ပွဲ Party");
    const mine = await owner.newPage();
    await mine.goto(`/mindmap/${id}`);
    const guest = await visit(browser, link.token);
    await expect(guest.page.getByText("Can edit")).toBeVisible();
    await expect(mine.locator('[title^="Guest"]').first()).toBeVisible({ timeout: 15_000 });

    expect((await request.patch(`/api/mindmaps/${id}/share/${link.id}`, { data: { permission: "VIEW" } })).status()).toBe(200);
    await expect(guest.page.getByText("View only")).toBeVisible({ timeout: 15_000 });
    await addIdea(mine, "Owner live");
    await expect(guest.page.getByText("Owner live")).toBeVisible({ timeout: 15_000 });
    await guest.context.close();
    await mine.close();
  });

  await test.step("the visitor was the saving tab: once their saves are refused, the owner's tab saves", async () => {
    const { id, link } = await sharedMap(request, "စာရင်း List");
    // So only a refused save can tell the visitor the link changed, their link check never
    // gets an answer.
    const guestContext = await browser.newContext();
    await guestContext.route("**/api/shared/*/access", (route) => route.abort());
    const guest = await guestContext.newPage();
    await guest.goto(`/shared/${link.token}`);
    await expect(guest.getByText("Main Idea")).toBeVisible();
    const mine = await owner.newPage();
    await mine.goto(`/mindmap/${id}`);
    await expect(mine.locator('[title^="Guest"]').first()).toBeVisible({ timeout: 15_000 });
    // The visitor is connected now; the owner's tab rejoining gets a later connection, so
    // the visitor is the room's saving tab — and the test checks that it is.
    await mine.reload();
    await expect(mine.locator('[title^="Guest"]').first()).toBeVisible({ timeout: 15_000 });
    const visitorSaves = guest.waitForRequest((r) => r.method() === "PATCH" && r.url().endsWith(`/api/shared/${link.token}`), { timeout: 15_000 });
    await addIdea(mine, "Owner before");
    await visitorSaves;
    await expectSaved(request, id, "Owner before");

    expect((await request.patch(`/api/mindmaps/${id}/share/${link.id}`, { data: { revoke: true } })).status()).toBe(200);
    await mine.waitForTimeout(1500);
    await addIdea(mine, "Owner after");
    await expectSaved(request, id, "Owner after");
    await expect(guest.getByText("This link has expired")).toBeVisible();
    await guestContext.close();
    await mine.close();
  });

  await owner.close();
});
