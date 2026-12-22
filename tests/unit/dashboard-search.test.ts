import { describe, it, expect } from "vitest";

import {
  compareNames,
  parseSort,
  parseTagIds,
  searchKey,
  searchMindmap,
  sortMindmaps,
  toggleTagId,
} from "@/lib/mindmap/dashboard-search";
import { buildDashboardWhere } from "@/lib/mindmap/dashboard-filter";
import type { MindmapContent, MindmapNode } from "@/types/mindmap";

// The dashboard's search, sort and tag filter (2b-16).

const idea = (id: string, label: string, note?: string): MindmapNode => ({
  id,
  type: "mindmapNode",
  position: { x: 0, y: 0 },
  data: { label, ...(note !== undefined ? { note } : {}) },
});
const map = (...nodes: MindmapNode[]): MindmapContent => ({ nodes, edges: [] });

describe("searchKey", () => {
  it("one Unicode form, no zero-width spaces, white space as one, any case", () => {
    expect(searchKey("ဦးစီး".normalize("NFD"))).toBe("ဦးစီး".normalize("NFC"));
    expect(searchKey("မင်္ဂလာ\u200Bပါ")).toBe("မင်္ဂလာပါ");
    expect(searchKey("a\u200C\u200D\u2060\uFEFFb")).toBe("ab");
    expect(searchKey("  Road \n\t Map  ")).toBe("road map");
  });
});

describe("searchMindmap", () => {
  const content = map(
    idea("r", "ခရီးစဉ် Travel"),
    idea("a", "Book flights", "Ask about the ဗီဇာ visa first"),
    idea("b", "Second visa idea"),
  );

  it("an empty search matches every map", () => {
    expect(searchMindmap("Anything", content, "  \u200B ")).toEqual({ snippet: null });
  });

  it("the title first: no snippet then (the card shows the title)", () => {
    expect(searchMindmap("Trip to Japan", content, "japan")).toEqual({ snippet: null });
  });

  it("an idea's text, then its note, in the map's order", () => {
    expect(searchMindmap("Plans", content, "FLIGHTS")).toEqual({
      snippet: { before: "Book ", match: "flights", after: "" },
    });
    // "visa" is in a's note before b's text: the first in order wins.
    expect(searchMindmap("Plans", content, "visa")).toEqual({
      snippet: { before: "Ask about the ဗီဇာ ", match: "visa", after: " first" },
    });
  });

  it("in one idea, its text before its note", () => {
    const both = map(idea("r", "visa plan", "the visa office"));
    expect(searchMindmap("x", both, "visa")).toEqual({ snippet: { before: "", match: "visa", after: " plan" } });
  });

  it("cuts only between whole letters (a Burmese cluster is never split), on both sides", () => {
    // ကို is one letter of 3 code units. 24 back from the match lands inside one: the
    // snippet starts at the next whole letter; 48 on lands inside one: it stops before.
    const text = `x${"ကို".repeat(12)} needle ${"ကို".repeat(20)}`;
    const hit = searchMindmap("x", map(idea("r", text)), "needle")!.snippet!;
    expect(hit).toEqual({ before: `…${"ကို".repeat(7)} `, match: "needle", after: ` ${"ကို".repeat(15)}…` });
  });

  it("finds Burmese typed another way, and across zero-width spaces", () => {
    const burmese = map(idea("r", "ဦးစီး\u200Bအဖွဲ့"));
    expect(searchMindmap("x", burmese, "ဦးစီး".normalize("NFD"))).not.toBeNull();
    expect(searchMindmap("x", burmese, "ဦးစီးအဖွဲ့")).toEqual({ snippet: { before: "", match: "ဦးစီးအဖွဲ့", after: "" } });
  });

  it("no match: null; unreadable content still lets the title match", () => {
    expect(searchMindmap("Plans", content, "budget")).toBeNull();
    expect(searchMindmap("Budget", null, "budget")).toEqual({ snippet: null });
    expect(searchMindmap("Plans", null, "budget")).toBeNull();
  });

  it("a long note is cut around the match, by whole letters, with … where it was cut", () => {
    const before = "က".repeat(30) + "ို".repeat(10); // Burmese clusters before the word
    const note = `${before} needle ${"ခ".repeat(80)}`;
    const hit = searchMindmap("x", map(idea("r", "Root", note)), "needle");
    const snippet = hit!.snippet!;
    expect(snippet.match).toBe("needle");
    expect(snippet.before.startsWith("…")).toBe(true);
    expect(snippet.after.endsWith("…")).toBe(true);
    // Never starts inside a cluster: no lone vowel sign after the …
    expect(snippet.before.slice(1)).toMatch(/^(?:ို|က)/);
    expect(snippet.before.length - 1).toBeLessThanOrEqual(24);
    expect(snippet.after.length - 1).toBeLessThanOrEqual(48);
    // Without the …s it's a piece of the note, word and all.
    expect(note).toContain(`${snippet.before.slice(1)}needle${snippet.after.slice(0, -1)}`);
  });

  it("a rare letter that lower-cases longer (Turkish İ): the text's start, nothing marked", () => {
    expect(searchMindmap("x", map(idea("r", "İstanbul trip")), "trip")).toEqual({
      snippet: { before: "İstanbul trip", match: "", after: "" },
    });
    const long = `İ ${"word ".repeat(20)}trip`;
    const hit = searchMindmap("x", map(idea("r", long)), "trip")!.snippet!;
    expect(hit.before.endsWith("…")).toBe(true);
    expect(hit.before.length - 1).toBeLessThanOrEqual(48);
    expect(hit.match).toBe("");
  });

  it("the snippet shows the text as cleaned (zero-width spaces gone, lines joined)", () => {
    const hit = searchMindmap("x", map(idea("r", "line one\nline\u200B two")), "line two");
    expect(hit).toEqual({ snippet: { before: "line one ", match: "line two", after: "" } });
  });
});

describe("sortMindmaps", () => {
  const list = [
    { title: "Map 10", updatedAt: "2026-03-01T00:00:00.000Z", createdAt: "2026-01-01T00:00:00.000Z" },
    { title: "map 2", updatedAt: "2026-05-01T00:00:00.000Z", createdAt: "2026-02-01T00:00:00.000Z" },
    { title: "Älpha", updatedAt: "2026-04-01T00:00:00.000Z", createdAt: "2026-03-01T00:00:00.000Z" },
    { title: "alpha", updatedAt: "2026-06-01T00:00:00.000Z", createdAt: "2026-03-01T00:00:00.000Z" },
  ];
  const titles = (sort: "edited" | "created" | "title") => sortMindmaps(list, sort).map((m) => m.title);

  it("last edited first", () => {
    expect(titles("edited")).toEqual(["alpha", "map 2", "Älpha", "Map 10"]);
  });

  it("newest created first; the same day by last edited", () => {
    expect(titles("created")).toEqual(["alpha", "Älpha", "map 2", "Map 10"]);
  });

  it("titles A→Z, numbers by value, case and accents ignored; ties by last edited", () => {
    expect(titles("title")).toEqual(["alpha", "Älpha", "map 2", "Map 10"]);
    // Ä and a are the same letter here: the one edited last comes first.
    const accents = [
      { title: "alpha", updatedAt: "2026-01-01T00:00:00.000Z", createdAt: "2026-01-01T00:00:00.000Z" },
      { title: "Älpha", updatedAt: "2026-02-01T00:00:00.000Z", createdAt: "2026-01-01T00:00:00.000Z" },
    ];
    expect(sortMindmaps(accents, "title").map((m) => m.title)).toEqual(["Älpha", "alpha"]);
  });

  it("doesn't change the list it's given", () => {
    // Its own list (oldest first), so no earlier test can have put it in order already.
    const given = [
      { title: "b", updatedAt: "2026-01-01T00:00:00.000Z", createdAt: "2026-01-01T00:00:00.000Z" },
      { title: "a", updatedAt: "2026-02-01T00:00:00.000Z", createdAt: "2026-02-01T00:00:00.000Z" },
    ];
    for (const sort of ["edited", "created", "title"] as const) {
      expect(sortMindmaps(given, sort).map((m) => m.title)).toEqual(["a", "b"]);
      expect(given.map((m) => m.title)).toEqual(["b", "a"]);
    }
  });

  it("compareNames uses the same order", () => {
    expect(["Tag 10", "tag 9", "Ärger"].sort(compareNames)).toEqual(["Ärger", "tag 9", "Tag 10"]);
  });
});

describe("parseSort", () => {
  it("reads the three sorts; anything else is last edited", () => {
    expect(parseSort("title")).toBe("title");
    expect(parseSort("created")).toBe("created");
    expect(parseSort("edited")).toBe("edited");
    expect(parseSort("TITLE")).toBe("edited");
    expect(parseSort(undefined)).toBe("edited");
    expect(parseSort("")).toBe("edited");
  });
});

describe("tag filter", () => {
  it("?tag=a,b reads as both; the old single ?tag=a as one; repeats and blanks dropped", () => {
    expect(parseTagIds("a,b")).toEqual(["a", "b"]);
    expect(parseTagIds("a")).toEqual(["a"]);
    expect(parseTagIds(" a, ,b,a ")).toEqual(["a", "b"]);
    expect(parseTagIds("")).toEqual([]);
    expect(parseTagIds(null)).toEqual([]);
    expect(parseTagIds(Array.from({ length: 30 }, (_, i) => `t${i}`).join(","))).toHaveLength(20);
  });

  it("toggling adds or takes away one tag; none left is no filter", () => {
    expect(toggleTagId([], "a")).toBe("a");
    expect(toggleTagId(["a"], "b")).toBe("a,b");
    expect(toggleTagId(["a", "b"], "a")).toBe("b");
    expect(toggleTagId(["a"], "a")).toBeNull();
  });

  it("the database filter: maps with every chosen tag", () => {
    expect(buildDashboardWhere({ ownerId: "u1", tagIds: ["t1", "t2"], isPostgres: false })).toEqual({
      ownerId: "u1",
      deletedAt: null,
      AND: [{ tags: { some: { id: "t1" } } }, { tags: { some: { id: "t2" } } }],
    });
    expect(buildDashboardWhere({ ownerId: "u1", tagIds: [], isPostgres: false })).toEqual({ ownerId: "u1", deletedAt: null });
    // Recently deleted: tags don't apply.
    expect(buildDashboardWhere({ ownerId: "u1", tagIds: ["t1", "t2"], deleted: true, isPostgres: false })).toEqual({
      ownerId: "u1",
      deletedAt: { not: null },
    });
  });
});

describe("thumbnailUrl", () => {
  it("the map's picture route, named by when the map last changed", async () => {
    const { thumbnailUrl } = await import("@/lib/mindmap/thumbnail-url");
    expect(thumbnailUrl("m1", "2026-05-01T00:00:00.000Z")).toBe("/api/mindmaps/m1/thumbnail?v=1777593600000");
    expect(thumbnailUrl("a/b", new Date(5))).toBe("/api/mindmaps/a%2Fb/thumbnail?v=5");
  });
});
