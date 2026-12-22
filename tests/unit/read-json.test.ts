import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";

import { isJsonRequest, readJsonBody } from "@/lib/read-json";

// 2b-18: write routes read only bodies sent as application/json.

const auth = vi.fn();
const mindmapCreate = vi.fn();
const getOwnedMindmap = vi.fn();
const applyMindmapUpdate = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: (...a: unknown[]) => auth(...a) }));
vi.mock("@/lib/prisma", () => ({ prisma: { mindmap: { create: (...a: unknown[]) => mindmapCreate(...a) } } }));
vi.mock("@/lib/permissions", () => ({ getOwnedMindmap: (...a: unknown[]) => getOwnedMindmap(...a) }));
vi.mock("@/lib/mindmap/update-content", () => ({ applyMindmapUpdate: (...a: unknown[]) => applyMindmapUpdate(...a) }));

const { POST: CREATE } = await import("@/app/api/mindmaps/route");
const { POST: BEACON } = await import("@/app/api/mindmaps/[id]/route");

function req(body: string | FormData | null, type: string | null, url = "http://localhost/api/mindmaps") {
  const headers = new Headers();
  if (type !== null) headers.set("Content-Type", type);
  return new Request(url, { method: "POST", headers, body }) as unknown as NextRequest;
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.mockResolvedValue({ user: { id: "u1" } });
  mindmapCreate.mockResolvedValue({ id: "m-new" });
  getOwnedMindmap.mockResolvedValue({ id: "m1", ownerId: "u1" });
  applyMindmapUpdate.mockResolvedValue({ ok: true });
});

describe("isJsonRequest / readJsonBody", () => {
  it("application/json, with or without a charset, any case", () => {
    for (const type of ["application/json", "application/json; charset=utf-8", "Application/JSON;charset=UTF-8", "application/json ; charset=utf-8"]) {
      expect(isJsonRequest(req("{}", type))).toBe(true);
    }
  });

  it("anything else isn't: what a form on another site can send, and look-alikes", () => {
    for (const type of [
      "text/plain",
      "text/plain;charset=UTF-8",
      "application/x-www-form-urlencoded",
      "multipart/form-data; boundary=x",
      "application/jsonp",
      "application/json-patch+json",
      "text/json",
      "",
    ]) {
      expect(isJsonRequest(req("{}", type))).toBe(false);
    }
    expect(isJsonRequest(req("{}", null))).toBe(false);
  });

  it("reads the body; malformed or empty JSON reads as null", async () => {
    expect(await readJsonBody(req('{"title":"ခေါင်းစဉ်"}', "application/json"))).toEqual({
      ok: true,
      body: { title: "ခေါင်းစဉ်" },
    });
    expect(await readJsonBody(req("{oops", "application/json"))).toEqual({ ok: true, body: null });
    expect(await readJsonBody(req("", "application/json"))).toEqual({ ok: true, body: null });
  });

  it("not JSON: 415 with a reason, and the body isn't read", async () => {
    const request = req('{"title":"x"}', "text/plain");
    const read = await readJsonBody(request);
    expect(read.ok).toBe(false);
    if (read.ok) return;
    expect(read.response.status).toBe(415);
    expect(await read.response.json()).toEqual({ error: "Send the body as JSON (Content-Type: application/json)" });
    expect(request.bodyUsed).toBe(false);
  });
});

describe("routes", () => {
  it("New map: a form-style post from elsewhere makes nothing", async () => {
    for (const [body, type] of [
      ['{"title":"x"}', "text/plain"],
      ["title=x", "application/x-www-form-urlencoded"],
      [null, null],
    ] as const) {
      const res = await CREATE(req(body, type));
      expect(res.status).toBe(415);
    }
    const form = new FormData();
    form.set("title", "x");
    expect((await CREATE(req(form, null))).status).toBe(415); // multipart (the browser sets the type)
    expect(mindmapCreate).not.toHaveBeenCalled();
  });

  it("…while the app's own JSON works, an empty or malformed body as before ({} → a blank map)", async () => {
    expect((await CREATE(req('{"title":"ခရီး"}', "application/json"))).status).toBe(201);
    expect(mindmapCreate.mock.calls[0][0].data.title).toBe("ခရီး");
    expect((await CREATE(req("", "application/json"))).status).toBe(201);
    expect(mindmapCreate.mock.calls[1][0].data.title).toBe("Untitled Mindmap");
  });

  it("not signed in: 401 first, whatever the type", async () => {
    auth.mockResolvedValue(null);
    expect((await CREATE(req("x", "text/plain"))).status).toBe(401);
  });

  it("the page-leave beacon route: JSON saves (202); anything else is a bare 415 and saves nothing", async () => {
    const params = { params: Promise.resolve({ id: "m1" }) };
    const url = "http://localhost/api/mindmaps/m1";
    const body = JSON.stringify({ content: { nodes: [], edges: [] } });
    const bad = await BEACON(req(body, "text/plain;charset=UTF-8", url), params);
    expect(bad.status).toBe(415);
    expect(await bad.text()).toBe("");
    expect(applyMindmapUpdate).not.toHaveBeenCalled();
    const good = await BEACON(req(body, "application/json", url), params);
    expect(good.status).toBe(202);
    expect(applyMindmapUpdate).toHaveBeenCalledTimes(1);
  });
});
