import { test, expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";

import { LOCAL_PORT, LAUNCH_SECRET } from "../../playwright.local.config";

// 2a-8 with a real mouse: dragging an idea brings its branch; dropping it onto
// another idea makes that idea its parent; both survive a save + reload.

const ORIGIN = `http://127.0.0.1:${LOCAL_PORT}`;
const AUTH = { Origin: ORIGIN, Cookie: `mm_launch=${LAUNCH_SECRET}` };

type Content = {
  nodes: { id: string; position: { x: number; y: number } }[];
  edges: { source: string; target: string; data?: { kind?: string } }[];
};

test.beforeEach(async ({ context }) => {
  await context.addCookies([
    { name: "mm_launch", value: LAUNCH_SECRET, url: ORIGIN, httpOnly: true, sameSite: "Strict" },
  ]);
});

const node = (id: string, label: string, x: number, y: number) => ({
  id,
  type: "mindmapNode",
  position: { x, y },
  data: { label },
});
const edge = (source: string, target: string) => ({ id: `e_${source}_${target}`, type: "mindmapEdge", source, target });

async function seedMap(request: APIRequestContext) {
  const created = await request.post("/api/mindmaps", { headers: AUTH, data: { title: "ဆွဲရွှေ့ Drag test" } });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const current = (await (await request.get(`/api/mindmaps/${id}`, { headers: AUTH })).json()) as { updatedAt: string };
  const saved = await request.patch(`/api/mindmaps/${id}`, {
    headers: AUTH,
    data: {
      title: "ဆွဲရွှေ့ Drag test",
      clientUpdatedAt: current.updatedAt,
      thumbnail: null,
      content: {
        nodes: [
          node("r", "ပင်မ Root", 0, 0),
          node("a", "Parent A", 260, -120),
          node("a1", "Child A1", 520, -120),
          node("b", "Idea B", 260, 140),
        ],
        edges: [edge("r", "a"), edge("a", "a1"), edge("r", "b")],
      },
    },
  });
  expect(saved.ok()).toBe(true);
  return id;
}

async function readContent(request: APIRequestContext, id: string): Promise<Content> {
  return ((await (await request.get(`/api/mindmaps/${id}`, { headers: AUTH })).json()) as { content: Content }).content;
}

// The saved map once `ready` holds for it (autosave may still be on its way).
async function savedContent(page: Page, request: APIRequestContext, id: string, ready: (c: Content) => boolean) {
  await expect.poll(async () => ready(await readContent(request, id)), { timeout: 10_000 }).toBe(true);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 10_000 });
  return readContent(request, id);
}

async function centreOf(locator: Locator) {
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const at = (c: Content, id: string) => c.nodes.find((n) => n.id === id)!.position;

test("dragging an idea brings its branch along; one undo puts both back", async ({ page, request }) => {
  const id = await seedMap(request);
  await page.goto(`/mindmap/${id}`);
  const a = page.locator('.react-flow__node[data-id="a"]');
  await expect(a).toBeVisible();

  const start = await centreOf(a);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 40, start.y - 60, { steps: 10 });
  await page.mouse.up();

  const moved = await savedContent(page, request, id, (c) => at(c, "a").x !== 260 || at(c, "a").y !== -120);
  const dA = { x: at(moved, "a").x - 260, y: at(moved, "a").y + 120 };
  expect(Math.abs(dA.x) + Math.abs(dA.y)).toBeGreaterThan(20);
  expect(at(moved, "a1").x - 520).toBeCloseTo(dA.x, 0);
  expect(at(moved, "a1").y + 120).toBeCloseTo(dA.y, 0);
  expect(at(moved, "b")).toEqual({ x: 260, y: 140 });

  await page.locator(".react-flow__pane").click({ position: { x: 40, y: 40 } });
  await page.keyboard.press("ControlOrMeta+z");
  const undone = await savedContent(page, request, id, (c) => at(c, "a").x === 260 && at(c, "a").y === -120);
  expect(at(undone, "a")).toEqual({ x: 260, y: -120 });
  expect(at(undone, "a1")).toEqual({ x: 520, y: -120 });
});

test("dropping an idea onto another shows “Move here” and makes it a child there", async ({ page, request }) => {
  const id = await seedMap(request);
  await page.goto(`/mindmap/${id}`);
  const b = page.locator('.react-flow__node[data-id="b"]');
  const a1 = page.locator('.react-flow__node[data-id="a1"]');
  await expect(b).toBeVisible();

  const from = await centreOf(b);
  const to = await centreOf(a1);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 15 });
  // The first few pixels only start the drag: line the dragged centre up exactly.
  const now = await centreOf(b);
  await page.mouse.move(to.x + (to.x - now.x), to.y + (to.y - now.y), { steps: 3 });
  await expect(a1.getByText("Move here")).toBeVisible();
  await page.mouse.up();
  await expect(page.getByText("Move here")).toHaveCount(0);

  const content = await savedContent(page, request, id, (c) => c.edges.some((e) => e.source === "a1" && e.target === "b"));
  const parents = content.edges.filter((e) => e.target === "b" && e.data?.kind !== "link");
  expect(parents.map((e) => e.source)).toEqual(["a1"]);
  await page.reload();
  await expect(page.locator('.react-flow__edge[data-id="e_a1_b"], [data-testid="rf__edge-e_a1_b"]')).toHaveCount(1);
});
