import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const { ensureLocalUser, LOCAL_USER_EMAIL } = await import("@/lib/local-user");
const { decodeContent } = await import("@/lib/mindmap/content-codec");
const { WELCOME_MAP_TITLE } = await import("@/lib/mindmap/templates");

type Row = { id: string; email: string; name: string | null };

/** A tiny in-memory user table with Prisma's unique-email behaviour and nested map create. */
function fakeDb(initial: Row[] = []) {
  const users = [...initial];
  const maps: { title: string; content: string; ownerId: string }[] = [];
  let pendingLookups: (() => void)[] | null = null;
  const db = {
    user: {
      findUnique: vi.fn(async ({ where }: { where: { email: string } }) => {
        // Lets a test hold every first lookup until all callers have made one (the race).
        if (pendingLookups) await new Promise<void>((r) => pendingLookups!.push(r));
        return users.find((u) => u.email === where.email) ?? null;
      }),
      create: vi.fn(
        async ({
          data,
        }: {
          data: { email: string; name: string; mindmaps?: { create: { title: string; content: string } } };
        }) => {
          if (users.some((u) => u.email === data.email)) {
            throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
          }
          const row = { id: `u${users.length + 1}`, email: data.email, name: data.name };
          users.push(row);
          if (data.mindmaps) maps.push({ ...data.mindmaps.create, ownerId: row.id });
          return row;
        },
      ),
    },
  };
  return {
    db: db as unknown as NonNullable<Parameters<typeof ensureLocalUser>[0]>,
    users,
    maps,
    holdLookups() {
      pendingLookups = [];
    },
    releaseLookups() {
      const waiting = pendingLookups ?? [];
      pendingLookups = null;
      waiting.forEach((r) => r());
    },
  };
}

describe("ensureLocalUser (W1.17 desktop welcome map)", () => {
  it("first launch: creates the user with exactly one welcome map", async () => {
    const f = fakeDb();
    const user = await ensureLocalUser(f.db);
    expect(user.email).toBe(LOCAL_USER_EMAIL);
    expect(f.users).toHaveLength(1);
    expect(f.maps).toHaveLength(1);
    expect(f.maps[0].title).toBe(WELCOME_MAP_TITLE);
    expect(f.maps[0].ownerId).toBe(user.id);
    const content = decodeContent(f.maps[0].content);
    expect(content.nodes.map((n) => n.data.label)).toContain("Press ? to see every shortcut");
  });

  it("an existing user gets nothing new — every later request is one lookup", async () => {
    const f = fakeDb([{ id: "cmr77", email: LOCAL_USER_EMAIL, name: "You" }]);
    const user = await ensureLocalUser(f.db);
    await ensureLocalUser(f.db);
    expect(user.id).toBe("cmr77");
    expect(f.maps).toHaveLength(0);
    expect(f.users).toHaveLength(1);
  });

  it("two first requests racing: one user, one welcome map, both get the same user", async () => {
    const f = fakeDb();
    f.holdLookups();
    const both = Promise.all([ensureLocalUser(f.db), ensureLocalUser(f.db)]);
    await new Promise((r) => setTimeout(r, 0));
    f.releaseLookups();
    const [a, b] = await both;
    expect(a.id).toBe(b.id);
    expect(f.users).toHaveLength(1);
    expect(f.maps).toHaveLength(1);
  });

  it("a real failure (not a race) still surfaces", async () => {
    const f = fakeDb();
    (f.db.user.create as unknown as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("disk full"));
    await expect(ensureLocalUser(f.db)).rejects.toThrow("disk full");
  });
});
