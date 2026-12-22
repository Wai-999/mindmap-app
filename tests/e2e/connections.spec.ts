import { test, expect, type Page, type Locator } from "@playwright/test";
import { uniqueEmail, TEST_PASSWORD } from "./fixtures";

// W1.9: the "+" on a node is also a connector. Dragging it onto another idea links
// the two; clicking it still adds a child; letting go back on the node does nothing.

interface Content {
  nodes: { id: string; data: { label: string } }[];
  edges: { source: string; target: string; data?: { kind?: string } }[];
}

async function openMapWithTwoIdeas(page: Page): Promise<string> {
  await page.goto("/register");
  await page.getByLabel("Name").fill("Connections");
  await page.getByLabel("Email").fill(uniqueEmail("connections"));
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole("button", { name: "New mindmap" }).click();
  await page.getByRole("button", { name: /Blank/ }).click();
  await expect(page).toHaveURL(/\/mindmap\//);
  const id = page.url().split("/mindmap/")[1];

  const current = await (await page.request.get(`/api/mindmaps/${id}`)).json();
  const idea = (nodeId: string, label: string, x: number) => ({
    id: nodeId,
    type: "mindmapNode",
    position: { x, y: 0 },
    data: { label, color: "#10b981" },
  });
  const res = await page.request.patch(`/api/mindmaps/${id}`, {
    data: {
      content: { ...current.content, nodes: [idea("alpha", "Alpha", 0), idea("beta", "Beta", 420)], edges: [] },
      clientUpdatedAt: current.updatedAt,
    },
  });
  expect(res.ok()).toBe(true);
  // Opens fitted, as the first time on this device: the view remembered when the blank
  // map was first shown (2b-9) would leave Beta off-screen now that the content changed.
  await page.evaluate((key) => localStorage.removeItem(key), `mindmap:view:${id}`);
  await page.reload();
  await expect(page.getByText("Alpha")).toBeVisible();
  await expect(page.getByText("Beta")).toBeVisible();
  return id;
}

async function savedContent(page: Page, id: string): Promise<Content> {
  await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 10_000 });
  return (await (await page.request.get(`/api/mindmaps/${id}`)).json()).content;
}

async function centerOf(locator: Locator) {
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function drag(page: Page, from: Locator, to: { x: number; y: number }) {
  const start = await centerOf(from);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
}

test("dragging a '+' onto another idea links them; nothing moves and no idea is added", async ({ page }) => {
  const id = await openMapWithTwoIdeas(page);
  const alpha = page.locator('.react-flow__node[data-id="alpha"]');
  const beta = page.locator('.react-flow__node[data-id="beta"]');
  const alphaBefore = await alpha.boundingBox();

  await alpha.click();
  await drag(page, alpha.locator('[data-handleid="plus-right"]'), await centerOf(beta));

  await expect.poll(async () => (await savedContent(page, id)).edges.length).toBe(1);
  const content = await savedContent(page, id);
  expect(content.nodes).toHaveLength(2);
  expect(content.edges[0]).toMatchObject({ source: "alpha", target: "beta", data: { kind: "link" } });
  expect(await alpha.boundingBox()).toEqual(alphaBefore);
});

test("letting go back on the idea it started from does nothing; a click still adds a child", async ({ page }) => {
  const id = await openMapWithTwoIdeas(page);
  const alpha = page.locator('.react-flow__node[data-id="alpha"]');

  await alpha.click();
  await drag(page, alpha.locator('[data-handleid="plus-right"]'), await centerOf(alpha));
  await page.waitForTimeout(1500);
  expect(await page.locator(".react-flow__node").count()).toBe(2);

  await alpha.locator('[data-handleid="plus-right"]').click();
  await expect(page.locator('[contenteditable="true"]')).toBeFocused();
  await page.keyboard.type("Child");
  await page.keyboard.press("Enter");

  const content = await savedContent(page, id);
  expect(content.nodes).toHaveLength(3);
  const child = content.nodes.find((n) => n.data.label === "Child")!;
  const edge = content.edges.find((e) => e.target === child.id)!;
  expect(edge.source).toBe("alpha");
  expect(edge.data?.kind).not.toBe("link");
});
