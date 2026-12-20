import { test, expect, type Page } from "@playwright/test";
import { uniqueEmail, TEST_PASSWORD } from "./fixtures";

async function registerAndOpenBlankMap(page: Page) {
  await page.goto("/register");
  await page.getByLabel("Name").fill("Save Trust");
  await page.getByLabel("Email").fill(uniqueEmail("save-trust"));
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole("button", { name: "New mindmap" }).click();
  await page.getByRole("button", { name: /Blank/ }).click();
  await expect(page).toHaveURL(/\/mindmap\//);
  await expect(page.locator(".react-flow__node").first()).toBeVisible();
}

async function addChild(page: Page, label: string) {
  await page.locator(".react-flow__node").first().click();
  await page.keyboard.press("Tab");
  await expect(page.locator('[contenteditable="true"]')).toBeFocused();
  await page.keyboard.type(label);
  await page.locator(".react-flow__pane").click({ position: { x: 50, y: 50 } });
}

// Simulates switching to another app and back: the page is hidden, then visible again,
// without unloading.
async function switchAppAndBack(page: Page) {
  await page.evaluate(() => {
    const set = (state: "hidden" | "visible") => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
      Object.defineProperty(document, "hidden", { configurable: true, get: () => state === "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    set("hidden");
    set("visible");
  });
}

test("switching apps mid-edit never reports your own edit as 'changed elsewhere'", async ({ page }) => {
  await registerAndOpenBlankMap(page);
  await addChild(page, "First");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 10_000 });

  // Edit, then leave the app before the 800 ms autosave debounce fires.
  await addChild(page, "Second");
  await switchAppAndBack(page);

  // Give the debounce, any retries and one 10 s fallback tick time to run.
  await page.waitForTimeout(12_000);
  await expect(page.getByText("This mindmap changed elsewhere")).toHaveCount(0);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByText("Second")).toBeVisible();
});
