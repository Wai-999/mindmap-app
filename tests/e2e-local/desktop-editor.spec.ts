import { test, expect } from "@playwright/test";

import { LOCAL_PORT, LAUNCH_SECRET } from "../../playwright.local.config";

const ORIGIN = `http://127.0.0.1:${LOCAL_PORT}`;

// What electron/main.js does before loading the app: hand the window the launch cookie.
test.beforeEach(async ({ context }) => {
  await context.addCookies([
    { name: "mm_launch", value: LAUNCH_SECRET, url: ORIGIN, httpOnly: true, sameSite: "Strict" },
  ]);
});

async function createMap(request: import("@playwright/test").APIRequestContext, title: string) {
  const res = await request.post("/api/mindmaps", {
    headers: { Origin: ORIGIN, Cookie: `mm_launch=${LAUNCH_SECRET}` },
    data: { title },
  });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

async function readMap(request: import("@playwright/test").APIRequestContext, id: string) {
  const res = await request.get(`/api/mindmaps/${id}`, { headers: { Cookie: `mm_launch=${LAUNCH_SECRET}` } });
  expect(res.status()).toBe(200);
  return (await res.json()) as { title: string; updatedAt: string; content: { nodes: { data: { label: string } }[] } };
}

test("the editor works end to end behind the guard: edit, autosave, reload", async ({ page, request }) => {
  const id = await createMap(request, "Desktop flow");
  await page.goto(`/mindmap/${id}`);
  await page.locator(".react-flow__node").first().click();
  await page.keyboard.press("Tab");
  await expect(page.locator('[contenteditable="true"]')).toBeFocused();
  await page.keyboard.type("ငွေကြေးမူဝါဒ Monetary policy");
  await page.locator(".react-flow__pane").click({ position: { x: 40, y: 40 } });
  await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 10_000 });

  await page.reload();
  await expect(page.getByText("ငွေကြေးမူဝါဒ Monetary policy")).toBeVisible();
});

test("the unload beacon carries the launch cookie and a same-origin signal, so it is accepted", async ({
  page,
  request,
}) => {
  const id = await createMap(request, "Beacon check");
  const before = await readMap(request, id);
  await page.goto(`/mindmap/${id}`);

  const queued = await page.evaluate(
    ({ id, updatedAt }) =>
      navigator.sendBeacon(
        `/api/mindmaps/${id}`,
        new Blob(
          [
            JSON.stringify({
              title: "Beacon check",
              clientUpdatedAt: updatedAt,
              thumbnail: null,
              content: {
                nodes: [{ id: "root", type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: "Saved by beacon" } }],
                edges: [],
              },
            }),
          ],
          { type: "application/json" },
        ),
      ),
    { id, updatedAt: before.updatedAt },
  );
  expect(queued).toBe(true);

  await expect
    .poll(async () => (await readMap(request, id)).content.nodes.map((n) => n.data.label).join(","), { timeout: 10_000 })
    .toBe("Saved by beacon");
});
