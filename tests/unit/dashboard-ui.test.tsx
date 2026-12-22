import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";

import { MindmapGrid } from "@/components/dashboard/mindmap-grid";
import { TagFilter } from "@/components/dashboard/tag-filter";
import { FolderSidebar } from "@/components/dashboard/folder-sidebar";
import { SearchInput } from "@/components/dashboard/search-input";
import { ManageTagsDialog } from "@/components/dashboard/manage-tags-dialog";
import { CreateMindmapButton } from "@/components/dashboard/create-mindmap-button";
import type { MindmapSummary, TagSummary } from "@/types/mindmap";

// The dashboard (2b-16): sort, search, the tag filter, Manage tags, counts.

const { nav, toastMock } = vi.hoisted(() => ({
  nav: {
    push: vi.fn<(href: string) => void>(),
    replace: vi.fn<(href: string) => void>(),
    refresh: vi.fn(),
    params: new URLSearchParams(),
  },
  toastMock: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => nav, useSearchParams: () => nav.params }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("sonner", () => ({ toast: toastMock }));

const tags: TagSummary[] = [
  { id: "t1", name: "Work", count: 2 },
  { id: "t2", name: "ခရီး", count: 1 },
];
const beta: MindmapSummary = {
  id: "m1",
  title: "Beta",
  updatedAt: "2026-05-01T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  thumbnail: "/api/mindmaps/m1/thumbnail?v=1777593600000",
  folderId: null,
  tags: [],
};
const alpha: MindmapSummary = {
  id: "m2",
  title: "alpha",
  updatedAt: "2026-04-01T00:00:00.000Z",
  createdAt: "2026-03-01T00:00:00.000Z",
  thumbnail: null,
  folderId: null,
  tags: [tags[1]],
  snippet: { before: "…the ", match: "ဗီဇာ", after: " visa first" },
};

function grid(props: Partial<Parameters<typeof MindmapGrid>[0]> = {}) {
  return render(
    <MindmapGrid
      initialMindmaps={[beta, alpha]}
      folders={[]}
      tags={tags}
      totalCount={2}
      activeFolderId={null}
      searchQuery=""
      sort="edited"
      {...props}
    />,
  );
}

const open = (name: string) =>
  act(() => {
    fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });
  });
const cardTitles = () => screen.getAllByRole("link").map((a) => a.querySelector("p")?.textContent);

beforeEach(() => {
  nav.push.mockClear();
  nav.replace.mockClear();
  nav.refresh.mockClear();
  nav.params = new URLSearchParams();
  toastMock.mockClear();
  toastMock.error.mockClear();
  document.cookie = "mindmap-sort=; max-age=0; path=/";
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("sort menu", () => {
  it("choosing Title remembers it in a cookie and orders the cards at once", () => {
    grid();
    expect(cardTitles()).toEqual(["Beta", "alpha"]);
    open("Sort by: Last edited");
    act(() => {
      fireEvent.click(screen.getByRole("menuitemradio", { name: "Title" }));
    });
    expect(document.cookie).toContain("mindmap-sort=title");
    expect(cardTitles()).toEqual(["alpha", "Beta"]);
    expect(nav.refresh).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Sort by: Title" })).toBeTruthy();
  });

  it("isn't offered in Recently deleted (newest deleted first there)", () => {
    grid({ view: "deleted" });
    expect(screen.queryByRole("button", { name: /Sort by/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Tags:/ })).toBeNull();
  });
});

describe("cards", () => {
  it("the picture loads lazily from its own address; a search snippet marks the match", () => {
    grid();
    const img = screen.getAllByRole("link")[0].querySelector("img")!;
    expect(img.getAttribute("src")).toBe(beta.thumbnail);
    expect(img.getAttribute("loading")).toBe("lazy");
    const snippet = screen.getByTestId("search-snippet");
    expect(snippet.textContent).toBe("…the ဗီဇာ visa first");
    expect(snippet.querySelector("mark")!.textContent).toBe("ဗီဇာ");
    cleanup();
    grid({ initialMindmaps: [{ ...alpha, snippet: { before: "İstanbul trip", match: "", after: "" } }] });
    expect(screen.getByTestId("search-snippet").textContent).toBe("İstanbul trip");
    expect(screen.getByTestId("search-snippet").querySelector("mark")).toBeNull();
  });

  it("nothing found: a search or a tag filter says so; an empty dashboard and trash as before", () => {
    grid({ initialMindmaps: [], searchQuery: "zzz" });
    expect(screen.getByText("No maps match")).toBeTruthy();
    cleanup();
    grid({ initialMindmaps: [], activeTagIds: ["t1"] });
    expect(screen.getByText("No maps match")).toBeTruthy();
    cleanup();
    grid({ initialMindmaps: [] });
    expect(screen.getByText("No mindmaps yet")).toBeTruthy();
    cleanup();
    grid({ initialMindmaps: [], view: "deleted", activeTagIds: ["t1"] });
    expect(screen.getByText("Nothing in Recently deleted")).toBeTruthy();
    cleanup();
    grid({ initialMindmaps: [], view: "deleted", searchQuery: "zzz" });
    expect(screen.getByText("No maps match")).toBeTruthy();
  });
});

describe("Tags menu", () => {
  it("shows the filter; picks several tags (staying open); clears; opens Manage tags", () => {
    nav.params = new URLSearchParams("folder=f1&tag=t1");
    const onManageTags = vi.fn();
    render(<TagFilter tags={tags} onManageTags={onManageTags} />);
    open("Tags: Work");
    const work = screen.getByRole("menuitemcheckbox", { name: "Work 2" });
    expect(work.getAttribute("aria-checked")).toBe("true");
    act(() => {
      fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "ခရီး 1" }));
    });
    expect(nav.push).toHaveBeenLastCalledWith("/dashboard?folder=f1&tag=t1%2Ct2");
    expect(screen.getByRole("menu")).toBeTruthy(); // still open
    act(() => {
      fireEvent.click(work);
    });
    expect(nav.push).toHaveBeenLastCalledWith("/dashboard?folder=f1");
    act(() => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Show all maps" }));
    });
    expect(nav.push).toHaveBeenLastCalledWith("/dashboard?folder=f1");
    open("Tags: Work");
    act(() => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Manage tags…" }));
    });
    expect(onManageTags).toHaveBeenCalledTimes(1);
  });

  it("names: all tags, one tag, or how many; nothing at all without tags", () => {
    render(<TagFilter tags={tags} onManageTags={() => {}} />);
    expect(screen.getByRole("button", { name: "Tags: All tags" })).toBeTruthy();
    open("Tags: All tags");
    expect(screen.queryByRole("menuitem", { name: "Show all maps" })).toBeNull(); // nothing to clear
    cleanup();
    cleanup();
    nav.params = new URLSearchParams("tag=t1,t2");
    render(<TagFilter tags={tags} onManageTags={() => {}} />);
    expect(screen.getByRole("button", { name: "Tags: 2 tags" })).toBeTruthy();
    cleanup();
    const { container } = render(<TagFilter tags={[]} onManageTags={() => {}} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("sidebar", () => {
  const folders = [
    { id: "f1", name: "School", count: 3 },
    { id: "f2", name: "Solo", count: 1 },
    { id: "f3", name: "Empty", count: 0 },
  ];

  function sidebar(onManageTags = vi.fn()) {
    render(
      <FolderSidebar
        folders={folders}
        activeFolderId="f1"
        onFoldersChange={() => {}}
        totalCount={5}
        tags={tags}
        onManageTags={onManageTags}
      />,
    );
    return onManageTags;
  }

  it("counts maps: all of them and each folder's", () => {
    sidebar();
    // Read out as “School 3 maps”.
    expect(screen.getByRole("button", { name: "All mindmaps 5 maps" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "School 3 maps" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Solo 1 map" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Empty 0 maps" })).toBeTruthy();
  });

  it("tag chips add or take away a tag from the filter; Manage tags is beside them", () => {
    nav.params = new URLSearchParams("folder=f1&tag=t1");
    const onManageTags = sidebar();
    expect(screen.getByRole("button", { name: "Work", pressed: true })).toBeTruthy();
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "ခရီး", pressed: false }));
    });
    expect(nav.push).toHaveBeenLastCalledWith("/dashboard?folder=f1&tag=t1%2Ct2");
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Work", pressed: true }));
    });
    expect(nav.push).toHaveBeenLastCalledWith("/dashboard?folder=f1");
    fireEvent.click(screen.getByRole("button", { name: "Manage tags" }));
    expect(onManageTags).toHaveBeenCalledTimes(1);
  });

  it("deleting a folder says how many maps it holds (they move, they aren't deleted)", () => {
    sidebar();
    const ask = (folder: string) => {
      open(`${folder} actions`);
      act(() => {
        fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
      });
      const text = screen.getByRole("alertdialog").textContent;
      act(() => {
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      });
      return text;
    };
    expect(ask("School")).toContain("Only the folder goes. Its 3 maps aren't deleted: they move to All mindmaps.");
    expect(ask("Solo")).toContain("Only the folder goes. Its 1 map isn't deleted: they move to All mindmaps.");
    expect(ask("Empty")).toContain("It's empty.");
  });

  it("no tags: no Tags section", () => {
    render(<FolderSidebar folders={[]} activeFolderId={null} onFoldersChange={() => {}} tags={[]} onManageTags={() => {}} />);
    expect(screen.queryByRole("button", { name: "Manage tags" })).toBeNull();
    expect(screen.queryByText("Tags")).toBeNull();
  });

  it("a tag chip from Recently deleted goes back to the maps in use", () => {
    nav.params = new URLSearchParams("view=deleted");
    sidebar();
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Work", pressed: false }));
    });
    expect(nav.push).toHaveBeenLastCalledWith("/dashboard?tag=t1");
  });
});

describe("search box", () => {
  it("waits for typing to pause, then replaces the address (Back doesn't step through each word)", () => {
    vi.useFakeTimers();
    nav.params = new URLSearchParams("folder=f1");
    render(<SearchInput initialQuery="" />);
    const box = screen.getByRole("textbox", { name: "Search maps and ideas" });
    fireEvent.change(box, { target: { value: "ro" } });
    fireEvent.change(box, { target: { value: "road " } });
    act(() => vi.advanceTimersByTime(299));
    expect(nav.replace).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(nav.replace).toHaveBeenCalledTimes(1);
    expect(nav.replace).toHaveBeenCalledWith("/dashboard?folder=f1&q=road");
    expect(nav.push).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: "  " } });
    act(() => vi.advanceTimersByTime(300));
    expect(nav.replace).toHaveBeenLastCalledWith("/dashboard?folder=f1");
  });

  it("doesn't search half-typed words while an input method is composing", () => {
    vi.useFakeTimers();
    render(<SearchInput initialQuery="" />);
    const box = screen.getByRole("textbox", { name: "Search maps and ideas" });
    fireEvent.compositionStart(box);
    fireEvent.change(box, { target: { value: "にほ" } });
    fireEvent.change(box, { target: { value: "日本" } });
    act(() => vi.advanceTimersByTime(1000));
    expect(nav.replace).not.toHaveBeenCalled();
    fireEvent.compositionEnd(box);
    act(() => vi.advanceTimersByTime(300));
    expect(nav.replace).toHaveBeenCalledTimes(1);
    expect(nav.replace).toHaveBeenCalledWith(`/dashboard?q=${encodeURIComponent("日本")}`);
  });
});

describe("Manage tags", () => {
  type Call = [string, RequestInit | undefined];
  function stubFetch(...responses: Response[]) {
    const fetchMock = vi.fn(async () => responses.shift() ?? new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    return () => (fetchMock.mock.calls as unknown as Call[]).map(([url, init]) => [url, init?.method, init?.body ?? null]);
  }
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  function renameTo(tag: string, name: string) {
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: tag }));
    });
    const field = screen.getByRole("textbox", { name: `New name for ${tag}` });
    fireEvent.change(field, { target: { value: name } });
    return field;
  }

  it("lists each tag with how many maps have it", () => {
    render(<ManageTagsDialog tags={tags} open onOpenChange={() => {}} />);
    const rows = within(screen.getByRole("list", { name: "Tags" })).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual(["Work2 maps", "ခရီး1 map"]);
  });

  it("renames in place (Enter), in one Unicode form", async () => {
    const calls = stubFetch(json({ tag: { id: "t1", name: "Job" } }));
    render(<ManageTagsDialog tags={tags} open onOpenChange={() => {}} />);
    const field = renameTo("Work", " ဦး".normalize("NFD"));
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    expect(calls()).toEqual([["/api/tags/t1", "PATCH", JSON.stringify({ name: "ဦး".normalize("NFC") })]]);
    expect(nav.refresh).toHaveBeenCalledTimes(1);
  });

  it("Escape or the same name: nothing is sent", async () => {
    const calls = stubFetch();
    const onOpenChange = vi.fn();
    render(<ManageTagsDialog tags={tags} open onOpenChange={onOpenChange} />);
    let field = renameTo("Work", "Other");
    act(() => {
      fireEvent.keyDown(field, { key: "Escape" });
    });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(onOpenChange).not.toHaveBeenCalled(); // Escape leaves the field, not the dialog
    field = renameTo("Work", "Work ");
    await act(async () => {
      fireEvent.blur(field);
    });
    expect(calls()).toEqual([]);
  });

  it("a name another tag has: asks to merge; merging moves the maps and leaves the filter", async () => {
    nav.params = new URLSearchParams("tag=t1");
    const calls = stubFetch(json({ error: "exists", tag: { id: "t2", name: "ခရီး" } }, 409), json({ merged: 2 }));
    render(<ManageTagsDialog tags={tags} open onOpenChange={() => {}} />);
    const field = renameTo("Work", "ခရီး");
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    const ask = screen.getByRole("alertdialog");
    expect(within(ask).getByText("Merge “Work” into “ခရီး”?")).toBeTruthy();
    expect(within(ask).getByText("2 maps tagged “Work” will be tagged “ခရီး”, and “Work” goes.")).toBeTruthy();
    await act(async () => {
      fireEvent.click(within(ask).getByRole("button", { name: "Merge" }));
    });
    expect(calls()[1]).toEqual(["/api/tags/t1", "PATCH", JSON.stringify({ mergeInto: "t2" })]);
    expect(toastMock).toHaveBeenCalledWith("Merged “Work” into “ခရီး”");
    expect(nav.push).toHaveBeenCalledWith("/dashboard?");
    expect(nav.refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("Merge into… from the row's menu", async () => {
    const calls = stubFetch(json({ merged: 1 }));
    render(<ManageTagsDialog tags={tags} open onOpenChange={() => {}} />);
    open("ခရီး actions");
    act(() => {
      fireEvent.keyDown(screen.getByRole("menuitem", { name: "Merge into" }), { key: "ArrowRight" });
    });
    act(() => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Work" }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Merge" }));
    });
    expect(calls()).toEqual([["/api/tags/t2", "PATCH", JSON.stringify({ mergeInto: "t1" })]]);
  });

  it("delete asks first, then the tag comes off its maps (and out of the filter)", async () => {
    nav.params = new URLSearchParams("tag=t1,t2");
    const calls = stubFetch(json({ id: "t2" }));
    render(<ManageTagsDialog tags={tags} open onOpenChange={() => {}} />);
    open("ခရီး actions");
    act(() => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    });
    const ask = screen.getByRole("alertdialog");
    expect(within(ask).getByText("Delete the tag “ခရီး”?")).toBeTruthy();
    expect(within(ask).getByText("It comes off 1 map. The maps aren't deleted.")).toBeTruthy();
    expect(calls()).toEqual([]);
    await act(async () => {
      fireEvent.click(within(ask).getByRole("button", { name: "Delete tag" }));
    });
    expect(calls()).toEqual([["/api/tags/t2", "DELETE", null]]);
    expect(toastMock).toHaveBeenCalledWith("Deleted the tag “ခရီး”");
    expect(nav.push).toHaveBeenCalledWith("/dashboard?tag=t1");
    expect(nav.refresh).toHaveBeenCalledTimes(1);
  });

  it("a tag that isn't in the filter leaves the address alone", async () => {
    nav.params = new URLSearchParams("tag=t1");
    stubFetch(json({ id: "t2" }));
    render(<ManageTagsDialog tags={tags} open onOpenChange={() => {}} />);
    open("ခရီး actions");
    act(() => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Delete tag" }));
    });
    expect(nav.push).not.toHaveBeenCalled();
    expect(nav.refresh).toHaveBeenCalledTimes(1);
  });

  it("failures say so and change nothing", async () => {
    stubFetch(json({}, 500), json({}, 500));
    render(<ManageTagsDialog tags={tags} open onOpenChange={() => {}} />);
    const field = renameTo("Work", "Job");
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    expect(toastMock.error).toHaveBeenCalledWith("Couldn't rename the tag.");
    open("ခရီး actions");
    act(() => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Delete tag" }));
    });
    expect(toastMock.error).toHaveBeenCalledWith("Couldn't delete the tag.");
    expect(nav.refresh).not.toHaveBeenCalled();
  });

  it("a merge that fails says so and changes nothing", async () => {
    nav.params = new URLSearchParams("tag=t2");
    stubFetch(json({}, 500));
    render(<ManageTagsDialog tags={tags} open onOpenChange={() => {}} />);
    open("ခရီး actions");
    act(() => {
      fireEvent.keyDown(screen.getByRole("menuitem", { name: "Merge into" }), { key: "ArrowRight" });
    });
    act(() => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Work" }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Merge" }));
    });
    expect(toastMock.error).toHaveBeenCalledWith("Couldn't merge the tags.");
    expect(toastMock).not.toHaveBeenCalled();
    expect(nav.push).not.toHaveBeenCalled();
    expect(nav.refresh).not.toHaveBeenCalled();
  });
});

describe("New mindmap", () => {
  it("a failure to create says so", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    render(<CreateMindmapButton />);
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: /New mindmap/ }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Blank/ }));
    });
    expect(toastMock.error).toHaveBeenCalledWith("Couldn't create the map. Please try again.");
    expect(nav.push).not.toHaveBeenCalled();
  });
});
