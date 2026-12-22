import { describe, it, expect } from "vitest";

import { buildDashboardWhere } from "@/lib/mindmap/dashboard-filter";

describe("buildDashboardWhere", () => {
  it("filters by owner only when no folder/query/tag are given", () => {
    expect(buildDashboardWhere({ ownerId: "u1", isPostgres: false })).toEqual({
      ownerId: "u1",
      deletedAt: null,
    });
  });

  it("adds a folderId filter when a folder is given", () => {
    const where = buildDashboardWhere({ ownerId: "u1", folderId: "f1", isPostgres: false });
    expect(where).toEqual({ ownerId: "u1", deletedAt: null, folderId: "f1" });
  });

  it("adds a case-insensitive title filter on Postgres", () => {
    const where = buildDashboardWhere({ ownerId: "u1", query: "Roadmap", isPostgres: true });
    expect(where).toEqual({
      ownerId: "u1",
      deletedAt: null,
      title: { contains: "Roadmap", mode: "insensitive" },
    });
  });

  it("omits the Postgres-only mode option on SQLite", () => {
    const where = buildDashboardWhere({ ownerId: "u1", query: "Roadmap", isPostgres: false });
    expect(where).toEqual({ ownerId: "u1", deletedAt: null, title: { contains: "Roadmap" } });
  });

  it("trims whitespace from the search query and ignores an empty query", () => {
    const where = buildDashboardWhere({ ownerId: "u1", query: "  ", isPostgres: false });
    expect(where).toEqual({ ownerId: "u1", deletedAt: null });
  });

  it("adds a tag filter when a tag is given", () => {
    const where = buildDashboardWhere({ ownerId: "u1", tagIds: ["t1"], isPostgres: false });
    expect(where).toEqual({ ownerId: "u1", deletedAt: null, tags: { some: { id: "t1" } } });
  });

  it("combines folder, query, and tag filters together", () => {
    const where = buildDashboardWhere({
      ownerId: "u1",
      folderId: "f1",
      query: "plan",
      tagIds: ["t1"],
      isPostgres: true,
    });
    expect(where).toEqual({
      ownerId: "u1",
      deletedAt: null,
      folderId: "f1",
      title: { contains: "plan", mode: "insensitive" },
      tags: { some: { id: "t1" } },
    });
  });

  it("Recently deleted: only deleted maps, still searchable; folders and tags don't apply", () => {
    expect(buildDashboardWhere({ ownerId: "u1", deleted: true, isPostgres: false })).toEqual({
      ownerId: "u1",
      deletedAt: { not: null },
    });
    const where = buildDashboardWhere({
      ownerId: "u1",
      deleted: true,
      folderId: "f1",
      tagIds: ["t1"],
      query: "ငွေ",
      isPostgres: true,
    });
    expect(where).toEqual({
      ownerId: "u1",
      deletedAt: { not: null },
      title: { contains: "ငွေ", mode: "insensitive" },
    });
  });
});
