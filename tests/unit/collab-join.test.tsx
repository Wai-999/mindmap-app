import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

import { mergeOnJoin, sameContent, type MapContent } from "@/lib/liveblocks/merge-on-join";
import { LiveblocksRoomProvider } from "@/components/editor/collab/liveblocks-room-provider";
import { useEditorStore } from "@/store/editor-store";
import { useLiveblocksStore } from "@/store/liveblocks-store";
import { useHistoryStore } from "@/store/history-store";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

// Joining a live room (found by the two-tab e2e, also on main): the room was seeded
// before the map loaded, so other tabs were handed an empty map — or the previous map —
// and saved it; and an edit made while the room loaded was overwritten by the room's
// copy as it arrived. Now the room waits for this map, and the room's copy is merged
// with this tab's edits instead of replacing them.

type Content = { nodes: unknown[]; edges: unknown[]; title?: string; savedAt?: string | null };

// A stand-in for @liveblocks/zustand with one copy of each room's storage: enterRoom
// starts loading; storageArrives() does what the middleware does when the room loads
// (keys the room lacks are filled from this tab, then this tab's copy becomes the
// room's, then loading ends); once loaded, this tab's writes reach the room.
const rooms = vi.hoisted(() => ({
  storage: {} as Record<string, Content | undefined>,
  firstFill: {} as Record<string, Content | undefined>,
  current: null as string | null,
  loaded: false,
  entered: [] as string[],
  left: 0,
  // 3w-3: who this tab is, and what the room says to it.
  self: null as { connectionId: number } | null,
  listeners: [] as ((message: { event: unknown; connectionId: number }) => void)[],
}));
const heldBack = vi.hoisted(() => ({ saves: 0 }));
vi.mock("@/store/autosave", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/store/autosave")>()),
  saveHeldBackEdits: () => void heldBack.saves++,
}));
vi.mock("@/store/liveblocks-store", async () => {
  const { create } = await import("zustand");
  const { subscribeWithSelector } = await import("zustand/middleware");
  type State = Content & {
    setContent: (nodes: unknown[], edges: unknown[]) => void;
    title: string;
    setTitle: (title: string) => void;
    savedAt: string | null;
    setSavedAt: (savedAt: string) => void;
    setSelectedNodeId: (id: string | null) => void;
    name: string;
    color: string;
    selectedNodeId: string | null;
    liveblocks: Record<string, unknown> & { isStorageLoading: boolean };
  };
  const useLiveblocksStore = create<State>()(
    subscribeWithSelector((set, get) => {
      const context = (patch: Record<string, unknown>) => set({ liveblocks: { ...get().liveblocks, ...patch } });
      return {
        nodes: [],
        edges: [],
        name: "",
        color: "",
        selectedNodeId: null,
        setContent: (nodes, edges) => {
          set({ nodes, edges });
          if (rooms.loaded && rooms.current) rooms.storage[rooms.current] = { ...rooms.storage[rooms.current], nodes, edges };
        },
        title: "",
        setTitle: (title) => {
          set({ title });
          if (rooms.loaded && rooms.current) rooms.storage[rooms.current] = { ...rooms.storage[rooms.current]!, title };
        },
        savedAt: null,
        setSavedAt: (savedAt) => {
          set({ savedAt });
          if (rooms.loaded && rooms.current) rooms.storage[rooms.current] = { ...rooms.storage[rooms.current]!, savedAt };
        },
        setSelectedNodeId: (id) => set({ selectedNodeId: id }),
        liveblocks: {
          isStorageLoading: false,
          room: null,
          others: [],
          enterRoom: (id: string) => {
            rooms.entered.push(id);
            rooms.current = id;
            rooms.loaded = false;
            context({
              isStorageLoading: true,
              room: {
                getSelf: () => rooms.self,
                subscribe: (_type: "event", listener: (typeof rooms.listeners)[number]) => {
                  rooms.listeners.push(listener);
                  return () => void (rooms.listeners = rooms.listeners.filter((l) => l !== listener));
                },
              },
            });
          },
          leaveRoom: () => {
            rooms.left++;
            rooms.current = null;
            rooms.loaded = false;
            context({ isStorageLoading: false, room: null });
          },
        },
      };
    }),
  );
  return { useLiveblocksStore };
});

function storageArrives() {
  act(() => {
    const id = rooms.current!;
    const s = useLiveblocksStore.getState();
    if (!rooms.storage[id]) rooms.firstFill[id] = { nodes: s.nodes, edges: s.edges, title: s.title };
    // Like the middleware: each key the room lacks is filled from this tab (an older
    // room may hold the map but no title yet).
    const stored = (rooms.storage[id] ??= { nodes: s.nodes, edges: s.edges });
    if (stored.title === undefined && s.title !== "") stored.title = s.title;
    if (!("savedAt" in stored)) stored.savedAt = s.savedAt; // 3w-1b: likewise its stamp
    rooms.loaded = true;
    useLiveblocksStore.setState({ nodes: stored.nodes as MindmapNode[], edges: stored.edges as MindmapEdge[], title: stored.title ?? "", savedAt: stored.savedAt ?? null });
    useLiveblocksStore.setState({ liveblocks: { ...useLiveblocksStore.getState().liveblocks, isStorageLoading: false } });
  });
}
function someoneElseWrites(content: MapContent) {
  act(() => {
    rooms.storage[rooms.current!] = { ...rooms.storage[rooms.current!], ...content };
    useLiveblocksStore.setState({ nodes: content.nodes, edges: content.edges });
  });
}
function someoneRenames(title: string) {
  act(() => {
    rooms.storage[rooms.current!] = { ...rooms.storage[rooms.current!]!, title };
    useLiveblocksStore.setState({ title });
  });
}

const idea = (id: string, label = id, extra: Partial<MindmapNode> = {}): MindmapNode => ({
  id,
  type: "mindmapNode",
  position: { x: 0, y: 0 },
  data: { label },
  ...extra,
});
const line = (source: string, target: string, kind?: "link"): MindmapEdge => ({
  id: `${source}-${target}`,
  type: "mindmapEdge",
  source,
  target,
  ...(kind ? { data: { kind } } : {}),
});
const map = (id: string, nodes: MindmapNode[], edges: MindmapEdge[] = []) =>
  useEditorStore.getState().loadMindmap({ id, title: id, nodes, edges, updatedAt: "2026-12-21T00:00:00.000Z" });
const labels = (content: { nodes: unknown[] } | undefined) => (content?.nodes as MindmapNode[] | undefined)?.map((n) => n.data.label);
const editorLabels = () => labels(useEditorStore.getState());
const ROOM = "mindmap:trip";
const trip = () => [idea("root", "ခရီး Trip")];

beforeEach(() => {
  rooms.storage = {};
  rooms.firstFill = {};
  rooms.current = null;
  rooms.loaded = false;
  rooms.entered = [];
  rooms.left = 0;
  rooms.self = null;
  rooms.listeners = [];
  heldBack.saves = 0;
  useLiveblocksStore.setState({ nodes: [], edges: [], title: "", savedAt: null });
  useEditorStore.setState({ mindmapId: null, nodes: [], edges: [], readOnly: false });
  useHistoryStore.getState().reset();
});
afterEach(() => cleanup());

describe("the room waits for this map", () => {
  it("not entered — nor seeded — until the editor holds this map; then seeded with it", () => {
    render(<LiveblocksRoomProvider mindmapId="trip" userName="A"><div /></LiveblocksRoomProvider>);
    expect(rooms.entered).toEqual([]);
    act(() => map("trip", trip()));
    expect(rooms.entered).toEqual([ROOM]);
    storageArrives();
    expect(labels(rooms.firstFill[ROOM])).toEqual(["ခရီး Trip"]); // not an empty map, even for a moment
    expect(labels(rooms.storage[ROOM])).toEqual(["ခရီး Trip"]);
    expect(editorLabels()).toEqual(["ခရီး Trip"]);
  });

  it("moving from one map to another: the old room is left first, the new one gets the new map — never the old one", () => {
    act(() => map("visa", [idea("v", "ဗီဇာ Visa")]));
    const { rerender } = render(<LiveblocksRoomProvider mindmapId="visa" userName="A"><div /></LiveblocksRoomProvider>);
    storageArrives();
    rerender(<LiveblocksRoomProvider mindmapId="trip" userName="A"><div /></LiveblocksRoomProvider>);
    expect([rooms.left, rooms.entered]).toEqual([1, ["mindmap:visa"]]); // the editor still holds Visa
    act(() => map("trip", trip()));
    expect(rooms.entered).toEqual(["mindmap:visa", ROOM]);
    storageArrives();
    expect(labels(rooms.firstFill[ROOM])).toEqual(["ခရီး Trip"]);
    expect(labels(rooms.storage[ROOM])).toEqual(["ခရီး Trip"]);
    expect(labels(rooms.storage["mindmap:visa"])).toEqual(["ဗီဇာ Visa"]);
  });
});

describe("joining a room that's already live", () => {
  function join(room: MapContent, opts: { canWrite?: boolean; readOnly?: boolean } = {}) {
    rooms.storage[ROOM] = room;
    act(() => {
      map("trip", trip());
      if (opts.readOnly) useEditorStore.setState({ readOnly: true });
    });
    render(<LiveblocksRoomProvider mindmapId="trip" userName="A" canWrite={opts.canWrite}><div /></LiveblocksRoomProvider>);
  }

  it("no edits here while it loads: shows the room's copy", () => {
    join({ nodes: [...trip(), idea("x", "Hotel")], edges: [line("root", "x")] });
    storageArrives();
    expect(editorLabels()).toEqual(["ခရီး Trip", "Hotel"]);
    expect(labels(rooms.storage[ROOM])).toEqual(["ခရီး Trip", "Hotel"]);
  });

  it("their change to an idea untouched here is shown", () => {
    join({ nodes: [idea("root", "ခရီးစဉ် Trip plan")], edges: [] });
    storageArrives();
    expect(editorLabels()).toEqual(["ခရီးစဉ် Trip plan"]);
  });

  it("a room that already holds this map changes nothing here: no save, Undo kept", () => {
    join({ nodes: trip(), edges: [] });
    act(() => useEditorStore.setState({ dirty: false }));
    const nodesBefore = useEditorStore.getState().nodes;
    storageArrives();
    expect([useEditorStore.getState().dirty, useEditorStore.getState().nodes]).toEqual([false, nodesBefore]);
  });

  it("an idea added here while it loads is kept — with theirs — and the room gets it", () => {
    join({ nodes: [...trip(), idea("x", "Hotel")], edges: [line("root", "x")] });
    let mine: string | null = null;
    act(() => {
      mine = useEditorStore.getState().addChildNode("root");
    });
    act(() => useEditorStore.getState().updateNodeLabel(mine!, "ဗီဇာ Visa"));
    expect(labels(rooms.storage[ROOM])).toEqual(["ခရီး Trip", "Hotel"]); // nothing pushed mid-load
    storageArrives();
    expect(editorLabels()).toEqual(["ခရီး Trip", "Hotel", "ဗီဇာ Visa"]);
    expect(labels(rooms.storage[ROOM])).toEqual(["ခရီး Trip", "Hotel", "ဗီဇာ Visa"]);
    expect(useEditorStore.getState().edges.map((e) => e.target).sort()).toEqual([mine, "x"].sort());
  });

  it("once loaded: their edits arrive, and edits here reach the room", () => {
    join({ nodes: trip(), edges: [] });
    storageArrives();
    someoneElseWrites({ nodes: [...trip(), idea("x", "Hotel")], edges: [line("root", "x")] });
    expect(editorLabels()).toEqual(["ခရီး Trip", "Hotel"]);
    act(() => useEditorStore.getState().updateNodeLabel("x", "ဟိုတယ် Hotel"));
    expect(labels(rooms.storage[ROOM])).toEqual(["ခရီး Trip", "ဟိုတယ် Hotel"]);
  });

  it("rejoining (a new name re-enters the same room): a change made there meanwhile is shown, not undone by an edit this tab already sent", () => {
    rooms.storage[ROOM] = { nodes: trip(), edges: [] };
    act(() => map("trip", trip()));
    const { rerender } = render(<LiveblocksRoomProvider mindmapId="trip" userName="A"><div /></LiveblocksRoomProvider>);
    storageArrives();
    act(() => useEditorStore.getState().updateNodeLabel("root", "ခရီး Trip — mine"));
    expect(labels(rooms.storage[ROOM])).toEqual(["ခရီး Trip — mine"]);
    rerender(<LiveblocksRoomProvider mindmapId="trip" userName="B"><div /></LiveblocksRoomProvider>);
    expect([rooms.left, rooms.entered]).toEqual([1, [ROOM, ROOM]]);
    rooms.storage[ROOM] = { nodes: [idea("root", "ခရီး Trip — theirs, later")], edges: [] };
    storageArrives();
    expect(editorLabels()).toEqual(["ခရီး Trip — theirs, later"]);
  });

  it("a view-only visitor never writes to the room", () => {
    join({ nodes: [idea("root", "ခရီးစဉ် Trip plan"), idea("x", "Hotel")], edges: [] }, { canWrite: false, readOnly: true });
    const before = rooms.storage[ROOM];
    storageArrives();
    expect(rooms.storage[ROOM]).toBe(before);
    expect(labels(rooms.storage[ROOM])).toEqual(["ခရီးစဉ် Trip plan", "Hotel"]);
  });

  // 3w-2: they used to keep the map as it was when they opened the link.
  it("a view-only visitor sees the room's copy on joining, and every edit after — saving nothing", () => {
    join({ nodes: [idea("root", "ခရီးစဉ် Trip plan"), idea("x", "Hotel")], edges: [] }, { canWrite: false, readOnly: true });
    storageArrives();
    expect(editorLabels()).toEqual(["ခရီးစဉ် Trip plan", "Hotel"]);
    someoneElseWrites({ nodes: [idea("root", "ခရီးစဉ် Trip plan"), idea("x", "ဟိုတယ် Hotel"), idea("y", "Flights")], edges: [] });
    expect(editorLabels()).toEqual(["ခရီးစဉ် Trip plan", "ဟိုတယ် Hotel", "Flights"]);
    expect(useEditorStore.getState().dirty).toBe(false);
    expect(labels(rooms.storage[ROOM])).toEqual(["ခရီးစဉ် Trip plan", "ဟိုတယ် Hotel", "Flights"]);
  });
});

// 3w-2: the title is in the room too. Only one tab in a room saves, so a rename made in
// another tab never reached the saved map — and the saving tab's next save put the old
// title back.
describe("the map's title in the room", () => {
  const title = () => useEditorStore.getState().title;
  function join(room: MapContent & { title?: string }, opts: { canWrite?: boolean; readOnly?: boolean } = {}) {
    rooms.storage[ROOM] = room;
    act(() => {
      map("trip", trip());
      if (opts.readOnly) useEditorStore.setState({ readOnly: true });
    });
    render(<LiveblocksRoomProvider mindmapId="trip" userName="A" canWrite={opts.canWrite}><div /></LiveblocksRoomProvider>);
  }

  it("a room this tab fills gets the map's title with it", () => {
    render(<LiveblocksRoomProvider mindmapId="trip" userName="A"><div /></LiveblocksRoomProvider>);
    act(() => map("trip", trip()));
    storageArrives();
    expect(rooms.firstFill[ROOM]?.title).toBe("trip");
    expect(rooms.storage[ROOM]?.title).toBe("trip");
  });

  it("joining: the room's title is shown — renamed there, it's the live one", () => {
    join({ nodes: trip(), edges: [], title: "ခရီးစဉ် Trip plan" });
    storageArrives();
    expect(title()).toBe("ခရီးစဉ် Trip plan");
    expect(rooms.storage[ROOM]?.title).toBe("ခရီးစဉ် Trip plan");
  });

  it("renamed here while it loads: this tab's title is kept, and the room gets it", () => {
    join({ nodes: trip(), edges: [], title: "ခရီးစဉ် Trip plan" });
    act(() => useEditorStore.getState().setTitle("Mine"));
    expect(rooms.storage[ROOM]?.title).toBe("ခရီးစဉ် Trip plan"); // nothing sent mid-load
    storageArrives();
    expect(title()).toBe("Mine");
    expect(rooms.storage[ROOM]?.title).toBe("Mine");
  });

  it("an older room holding the map but no title yet gets this tab's", () => {
    join({ nodes: trip(), edges: [] });
    storageArrives();
    expect(title()).toBe("trip");
    expect(rooms.storage[ROOM]?.title).toBe("trip");
  });

  it("once loaded: a rename either way reaches the other — and isn't echoed back as theirs", () => {
    join({ nodes: trip(), edges: [], title: "trip" });
    storageArrives();
    someoneRenames("ပွဲ Party");
    expect(title()).toBe("ပွဲ Party");
    expect(useEditorStore.getState().dirty).toBe(true); // saved here if this tab is the saver
    act(() => useEditorStore.getState().setTitle("ပွဲ Party 2027"));
    expect(rooms.storage[ROOM]?.title).toBe("ပွဲ Party 2027");
    // This tab's own rename coming back from the room isn't a remote rename: Undo stays.
    expect(useHistoryStore.getState().past.length).toBeGreaterThan(0);
    act(() => useEditorStore.getState().undo());
    expect(title()).toBe("ပွဲ Party");
  });

  it("a room holding a blank title gets this tab's (a title is never blank)", () => {
    join({ nodes: trip(), edges: [], title: "" });
    storageArrives();
    expect(title()).toBe("trip");
    expect(rooms.storage[ROOM]?.title).toBe("trip");
  });

  it("a view-only visitor sees the room's title and renames live, and never writes one", () => {
    join({ nodes: trip(), edges: [], title: "ခရီးစဉ် Trip plan" }, { canWrite: false, readOnly: true });
    storageArrives();
    expect(title()).toBe("ခရီးစဉ် Trip plan");
    someoneRenames("ပွဲ Party");
    expect(title()).toBe("ပွဲ Party");
    expect(useEditorStore.getState().dirty).toBe(false);
    expect(rooms.storage[ROOM]?.title).toBe("ပွဲ Party");
  });

  it("a view-only visitor in an older room without a title keeps the map's, and writes none", () => {
    join({ nodes: trip(), edges: [] }, { canWrite: false, readOnly: true });
    storageArrives();
    expect(title()).toBe("trip");
    expect(rooms.storage[ROOM]?.title).toBeUndefined();
  });
});

describe("merging this tab's edits into the room's copy", () => {
  const base: MapContent = { nodes: [idea("a", "A"), idea("b", "B"), idea("c", "C")], edges: [line("a", "b"), line("a", "c")] };
  const merged = (local: MapContent, remote: MapContent) => mergeOnJoin(base, local, remote);
  const ids = (list: { id: string }[]) => list.map((x) => x.id);

  it("nothing changed here: the room's copy, in the room's order", () => {
    const remote = { nodes: [idea("c", "C"), idea("a", "A!"), idea("b", "B")], edges: base.edges };
    expect(merged(base, remote)).toEqual(remote);
  });

  it("added here and added there: both, mine after theirs", () => {
    const local = { nodes: [...base.nodes, idea("m", "mine")], edges: [...base.edges, line("a", "m")] };
    const remote = { nodes: [...base.nodes, idea("t", "theirs")], edges: [...base.edges, line("a", "t")] };
    const out = merged(local, remote);
    expect(ids(out.nodes)).toEqual(["a", "b", "c", "t", "m"]);
    expect(ids(out.edges)).toEqual(["a-b", "a-c", "a-t", "a-m"]);
  });

  it("an idea changed here keeps my change; their change to another idea is kept too", () => {
    const local = { nodes: [idea("a", "A mine"), idea("b", "B"), idea("c", "C")], edges: base.edges };
    const remote = { nodes: [idea("a", "A"), idea("b", "B theirs"), idea("c", "C")], edges: base.edges };
    expect(labels(merged(local, remote))).toEqual(["A mine", "B theirs", "C"]);
  });

  it("removed here stays removed — unless they changed it meanwhile, then their edit is kept", () => {
    const local = { nodes: [idea("a", "A")], edges: [] };
    const remote = { nodes: [idea("a", "A"), idea("b", "B"), idea("c", "C theirs")], edges: base.edges };
    const out = merged(local, remote);
    expect(labels(out)).toEqual(["A", "C theirs"]);
    expect(ids(out.edges)).toEqual(["a-c"]);
  });

  it("changed here but removed there: kept, as changed here", () => {
    const local = { nodes: [idea("a", "A"), idea("b", "B mine"), idea("c", "C")], edges: base.edges };
    const remote = { nodes: [idea("a", "A"), idea("c", "C")], edges: [line("a", "c")] };
    expect(labels(merged(local, remote))).toEqual(["A", "C", "B mine"]);
  });

  it("React Flow's own bookkeeping (measured size, selected, dragging) isn't an edit", () => {
    const local = {
      nodes: base.nodes.map((n) => ({ ...n, measured: { width: 120, height: 42 }, selected: true, dragging: false })),
      edges: base.edges,
    };
    const remote = { nodes: [idea("a", "A theirs"), idea("b", "B"), idea("c", "C")], edges: base.edges };
    expect(labels(merged(local, remote))).toEqual(["A theirs", "B", "C"]);
  });

  it("only React Flow's own top-level fields are bookkeeping — an idea's content isn't, whatever its names", () => {
    const local = { nodes: [idea("a", "A", { data: { label: "A", ...{ selected: true } } as MindmapNode["data"] }), idea("b", "B"), idea("c", "C")], edges: base.edges };
    const out = merged(local, base);
    expect((out.nodes[0].data as Record<string, unknown>).selected).toBe(true);
  });

  it("a line to an idea removed here goes; a line removed here stays removed", () => {
    const local = { nodes: [idea("a", "A"), idea("b", "B")], edges: [] };
    const remote = { nodes: base.nodes, edges: [...base.edges, line("c", "b", "link")] };
    expect(merged(local, remote).edges).toEqual([]);
  });

  it("the same ideas and lines, React Flow's bookkeeping aside, are the same content", () => {
    const measured = { nodes: base.nodes.map((n) => ({ ...n, measured: { width: 1, height: 1 } })), edges: base.edges };
    expect(sameContent(base, measured)).toBe(true);
    expect(sameContent(base, { ...base, nodes: [idea("a", "A"), idea("b", "B"), idea("c", "ဂ")] })).toBe(false);
    expect(sameContent(base, { ...base, edges: [line("a", "b")] })).toBe(false);
  });

  // A room filled on the server hands its copy back in Liveblocks' own field order.
  it("the same idea with its fields in another order, at any depth, is the same — and no edit", () => {
    const reorder = (value: unknown): unknown =>
      Array.isArray(value)
        ? value.map(reorder)
        : value && typeof value === "object"
          ? Object.fromEntries(Object.entries(value).reverse().map(([k, v]) => [k, reorder(v)]))
          : value;
    const rich = (label: string) => idea("a", label, { position: { x: 3, y: 4 }, data: { label, note: "ခ", tags: ["x"] } as MindmapNode["data"] });
    const mine = { nodes: [rich("A"), idea("b", "B"), idea("c", "C")], edges: base.edges };
    const theirs = reorder(mine) as MapContent;
    expect(JSON.stringify(theirs)).not.toBe(JSON.stringify(mine));
    expect(sameContent(mine, theirs)).toBe(true);
    // Not mistaken for an edit here: their change to "a" wins over my (unchanged) copy.
    const theirsChanged = reorder({ ...mine, nodes: [rich("A theirs"), idea("b", "B"), idea("c", "C")] }) as MapContent;
    expect(labels(mergeOnJoin(mine, reorder(mine) as MapContent, theirsChanged))).toEqual(["A theirs", "B", "C"]);
  });
});

// 3w-3, from a two-browser probe: turning a link off didn't reach anyone who had the map
// open, and a visitor whose saves were all refused could stay the room's saving tab.
describe("a share link changing, and handing saving over", () => {
  function inRoom(canWrite = true) {
    act(() => map("trip", trip()));
    const view = render(<LiveblocksRoomProvider mindmapId="trip" userName="A" canWrite={canWrite}><div /></LiveblocksRoomProvider>);
    storageArrives();
    return view;
  }
  const others = (list: { connectionId: number; canWrite: boolean }[]) =>
    act(() =>
      useLiveblocksStore.setState({
        // Only what electing the saving tab reads (the mock stands in for the rest).
        liveblocks: { ...useLiveblocksStore.getState().liveblocks, others: list as never },
      }),
    );
  const roomSays = (event: unknown) => act(() => rooms.listeners.forEach((l) => l({ event, connectionId: -1 })));

  it("the server saying the map's links changed reaches the page; nothing else does", () => {
    const heard = vi.fn();
    window.addEventListener("mindmap:share-links-changed", heard);
    inRoom(false);
    roomSays({ type: "something-else" });
    roomSays("share-links-changed");
    expect(heard).not.toHaveBeenCalled();
    roomSays({ type: "share-links-changed" });
    expect(heard).toHaveBeenCalledTimes(1);
    window.removeEventListener("mindmap:share-links-changed", heard);
  });

  it("leaving the room stops listening", () => {
    const view = inRoom();
    expect(rooms.listeners).toHaveLength(1);
    view.unmount();
    expect(rooms.listeners).toHaveLength(0);
  });

  it("the saving tab leaves: this tab, now the saving tab, saves what it held back", () => {
    rooms.self = { connectionId: 5 };
    inRoom();
    others([{ connectionId: 2, canWrite: true }]);
    expect(heldBack.saves).toBe(0); // tab 2 saves
    others([{ connectionId: 2, canWrite: true }, { connectionId: 9, canWrite: true }]);
    expect(heldBack.saves).toBe(0);
    others([{ connectionId: 9, canWrite: true }]);
    expect(heldBack.saves).toBe(1);
  });

  it("a lower-numbered viewer doesn't stop this tab being the saving tab", () => {
    rooms.self = { connectionId: 5 };
    inRoom();
    others([{ connectionId: 2, canWrite: false }]);
    expect(heldBack.saves).toBe(1);
  });

  it("after leaving, others coming and going asks nothing", () => {
    rooms.self = { connectionId: 5 };
    const view = inRoom();
    view.unmount();
    others([]);
    expect(heldBack.saves).toBe(0);
  });
});

// 3w-1b (found by the full web e2e): a tab that edits without the room — its live
// connection blocked, Liveblocks down, the sign-in limit reached — saves straight to the
// database, and the room keeps the older copy. The next tab to join merged that older copy
// in as someone's edit: the newer work undone, and saved that way.
describe("a room whose copy is older than the saved map", () => {
  const SAVED = "2026-12-21T00:00:00.000Z"; // this tab's saved copy (see map())
  const EARLIER = "2026-12-20T09:00:00.000Z";
  const LATER = "2026-12-21T05:00:00.000Z";
  const older = (savedAt?: string): Content => ({
    nodes: [idea("old", "Main Idea")],
    edges: [],
    title: "Old title",
    ...(savedAt ? { savedAt } : {}),
  });
  function join(room: Content, opts: { canWrite?: boolean; others?: { connectionId: number; canWrite: boolean }[] } = {}) {
    rooms.storage[ROOM] = room;
    act(() => map("trip", trip()));
    const view = render(<LiveblocksRoomProvider mindmapId="trip" userName="A" canWrite={opts.canWrite}><div /></LiveblocksRoomProvider>);
    act(() => useLiveblocksStore.setState({ liveblocks: { ...useLiveblocksStore.getState().liveblocks, others: (opts.others ?? []) as never } }));
    return view;
  }
  const saved = (updatedAt: string) => act(() => useEditorStore.setState({ lastSyncedUpdatedAt: updatedAt }));

  it("saved since, and no one here: the saved map is shown, and the room gets it — ideas, title, stamp", () => {
    join(older(EARLIER));
    storageArrives();
    expect(editorLabels()).toEqual(["ခရီး Trip"]);
    expect(useEditorStore.getState().title).toBe("trip");
    expect(useEditorStore.getState().dirty).toBe(false); // nothing new to save
    expect(labels(rooms.storage[ROOM])).toEqual(["ခရီး Trip"]);
    expect(rooms.storage[ROOM]!.title).toBe("trip");
    expect(rooms.storage[ROOM]!.savedAt).toBe(SAVED);
  });

  it("an idea added here while it loaded comes along", () => {
    join(older(EARLIER));
    act(() => useEditorStore.setState({ nodes: [...trip(), idea("new", "ဟိုတယ် Hotel")] }));
    storageArrives();
    expect(labels(rooms.storage[ROOM])).toEqual(["ခရီး Trip", "ဟိုတယ် Hotel"]);
  });

  it("whoever else is here (a newcomer can't know yet, the e2e showed): still the saved map", () => {
    join(older(EARLIER), { others: [{ connectionId: 2, canWrite: true }, { connectionId: 3, canWrite: false }] });
    storageArrives();
    expect(editorLabels()).toEqual(["ခရီး Trip"]);
    expect(rooms.storage[ROOM]!.savedAt).toBe(SAVED);
  });

  it("a view-only visitor writes nothing, whatever the stamp", () => {
    join(older(EARLIER), { canWrite: false });
    storageArrives();
    expect(rooms.storage[ROOM]).toMatchObject({ title: "Old title", savedAt: EARLIER });
    expect(labels(rooms.storage[ROOM])).toEqual(["Main Idea"]);
  });

  it("the room's stamp is this saved copy: its newer, unsaved edit is kept (a tab closed before saving)", () => {
    join({ nodes: [...trip(), idea("x", "Hotel")], edges: [], title: "trip", savedAt: SAVED });
    storageArrives();
    expect(editorLabels()).toEqual(["ခရီး Trip", "Hotel"]);
    expect(useEditorStore.getState().dirty).toBe(true); // saved from here
  });

  it("the room's stamp is newer than this page's copy (saved after it loaded): the room's", () => {
    join({ nodes: [idea("root", "ခရီးစဉ် Trip plan")], edges: [], title: "trip", savedAt: LATER });
    storageArrives();
    expect(editorLabels()).toEqual(["ခရီးစဉ် Trip plan"]);
  });

  it("a room from before the stamp: as always — and the first save stamps it", () => {
    join(older());
    storageArrives();
    expect(editorLabels()).toEqual(["Main Idea"]);
    expect(rooms.storage[ROOM]!.savedAt).toBeNull();
    saved(LATER);
    expect(rooms.storage[ROOM]!.savedAt).toBe(LATER);
  });

  it("each save moves the stamp on, never back", () => {
    join({ nodes: trip(), edges: [], title: "trip", savedAt: SAVED });
    storageArrives();
    saved(LATER);
    expect(rooms.storage[ROOM]!.savedAt).toBe(LATER);
    saved(EARLIER); // a slower tab's older answer
    expect(rooms.storage[ROOM]!.savedAt).toBe(LATER);
  });

  it("not before the room has loaded, and never by a view-only visitor", () => {
    join(older(EARLIER));
    saved(LATER);
    expect(rooms.storage[ROOM]!.savedAt).toBe(EARLIER);
    cleanup();
    // A room without a stamp, a save while it loads: the room isn't labelled with this
    // tab's copy as it fills in what it lacks — that would hide that it's behind.
    join(older());
    saved(LATER);
    storageArrives();
    expect(rooms.storage[ROOM]!.savedAt).toBeNull();
    expect(editorLabels()).toEqual(["Main Idea"]); // as always for such a room
    cleanup();
    join({ nodes: trip(), edges: [], title: "trip", savedAt: SAVED }, { canWrite: false });
    storageArrives();
    saved(LATER);
    expect(rooms.storage[ROOM]!.savedAt).toBe(SAVED);
    expect(editorLabels()).toEqual(["ခရီး Trip"]);
  });

  it("moving to another map: a room without a stamp isn't given the last room's", () => {
    rooms.storage["mindmap:visa"] = { nodes: [idea("v", "ဗီဇာ Visa")], edges: [], title: "visa", savedAt: LATER };
    act(() => map("visa", [idea("v", "ဗီဇာ Visa")]));
    const { rerender } = render(<LiveblocksRoomProvider mindmapId="visa" userName="A"><div /></LiveblocksRoomProvider>);
    storageArrives();
    expect(useLiveblocksStore.getState().savedAt).toBe(LATER);
    rooms.storage[ROOM] = { nodes: trip(), edges: [], title: "trip" };
    rerender(<LiveblocksRoomProvider mindmapId="trip" userName="A"><div /></LiveblocksRoomProvider>);
    act(() => map("trip", trip()));
    storageArrives();
    expect(rooms.storage[ROOM]!.savedAt).toBeNull();
  });
});
