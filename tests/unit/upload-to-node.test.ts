import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// What a person is told when a file can't be added to an idea.
const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: { error: (...a: unknown[]) => toastError(...a) } }));
const { uploadToNode } = await import("@/components/editor/use-upload-files");

const file = (name: string) => new File(["x"], name, { type: "image/png" });
const answer = (status: number) => vi.fn(async () => new Response(JSON.stringify({ error: "no" }), { status }));

describe("uploadToNode, when the server says no", () => {
  beforeEach(() => toastError.mockReset());
  afterEach(() => vi.unstubAllGlobals());

  it("over a share link's allowance (3w-5b): one message for the whole drop, not one per file", async () => {
    vi.stubGlobal("fetch", answer(429));
    const results = await Promise.all(["ကမ်းခြေ.png", "b.png", "c.png"].map((name) => uploadToNode("/api/shared/tok", "n1", file(name))));
    expect(results).toEqual([null, null, null]);
    expect(toastError).toHaveBeenCalledTimes(3);
    const ids = toastError.mock.calls.map(([, options]) => (options as { id?: string } | undefined)?.id);
    expect(new Set(ids)).toEqual(new Set(["upload-rate-limited"])); // sonner shows one toast per id
    expect(toastError.mock.calls[0][0]).toMatch(/Too many files at once/);
  });

  it("too large, or any other refusal: named per file, as before", async () => {
    vi.stubGlobal("fetch", answer(413));
    await uploadToNode("/api/mindmaps/m1", "n1", file("big.png"));
    expect(toastError).toHaveBeenLastCalledWith('"big.png" is too large (max 10MB).');
    vi.stubGlobal("fetch", answer(500));
    await uploadToNode("/api/mindmaps/m1", "n1", file("a.png"));
    expect(toastError).toHaveBeenLastCalledWith('Couldn\'t upload "a.png".');
  });
});
