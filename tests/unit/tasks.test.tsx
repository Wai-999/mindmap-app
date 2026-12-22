import { describe, it, expect, afterEach, beforeAll, beforeEach, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ReactFlow, ReactFlowProvider } from "@xyflow/react";

import { formatDueDate, getBranchTaskTallies, isOverdue, localDateKey } from "@/lib/mindmap/tasks";
import { BranchTaskTally, TaskCheck } from "@/components/editor/nodes/task-check";
import { MindmapNode } from "@/components/editor/nodes/mindmap-node";
import { useEditorStore } from "@/store/editor-store";
import { useHistoryStore } from "@/store/history-store";
import type { MindmapEdge, MindmapNode as MindmapNodeType, MindmapNodeData } from "@/types/mindmap";

// Tasks on the canvas (2b-12).

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  globalThis.DOMMatrixReadOnly ??= class {
    m22 = 1;
    constructor() {}
  } as unknown as typeof DOMMatrixReadOnly;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function idea(id: string, data: Partial<MindmapNodeData> = {}, x = 0, y = 0): MindmapNodeType {
  return { id, type: "mindmapNode", position: { x, y }, measured: { width: 150, height: 44 }, data: { label: id, ...data } };
}
const branch = (source: string, target: string): MindmapEdge => ({ id: `${source}-${target}`, type: "mindmapEdge", source, target });
const link = (source: string, target: string): MindmapEdge => ({ ...branch(source, target), id: `l-${source}-${target}`, data: { kind: "link" } });

function load(nodes: MindmapNodeType[], edges: MindmapEdge[] = [], readOnly = false) {
  useEditorStore.getState().loadMindmap({ id: "m", title: "t", nodes, edges, updatedAt: "2024-01-01T00:00:00.000Z", readOnly });
  useHistoryStore.getState().reset();
}
const st = () => useEditorStore.getState();
const taskOf = (id: string) => st().nodes.find((n) => n.id === id)!.data.task;

describe("today, where the user is", () => {
  const tz = process.env.TZ;
  afterEach(() => {
    process.env.TZ = tz;
  });

  it("is the local day, not London's", () => {
    process.env.TZ = "Asia/Yangon"; // UTC+6:30
    const earlyMorning = new Date(2026, 0, 1, 3, 0); // still 31 Dec in London
    expect(earlyMorning.toISOString().slice(0, 10)).toBe("2025-12-31");
    expect(localDateKey(earlyMorning)).toBe("2026-01-01");

    process.env.TZ = "America/Los_Angeles";
    const evening = new Date(2026, 11, 21, 20, 0); // already 22 Dec in London
    expect(evening.toISOString().slice(0, 10)).toBe("2026-12-22");
    expect(localDateKey(evening)).toBe("2026-12-21");
  });

  it("overdue: not done and its day is over — due today isn't", () => {
    const today = "2026-12-21";
    expect(isOverdue({ done: false, dueDate: "2026-12-20" }, today)).toBe(true);
    expect(isOverdue({ done: false, dueDate: "2025-12-31" }, today)).toBe(true);
    expect(isOverdue({ done: false, dueDate: "2026-12-21" }, today)).toBe(false);
    expect(isOverdue({ done: false, dueDate: "2026-12-22" }, today)).toBe(false);
    expect(isOverdue({ done: true, dueDate: "2026-12-20" }, today)).toBe(false);
    expect(isOverdue({ done: false }, today)).toBe(false);
    expect(isOverdue({ done: false, dueDate: "2026-1-5" }, today)).toBe(false); // not a picked date
    expect(isOverdue(undefined, today)).toBe(false);
  });

  it("uses today by default", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 21, 12, 0));
    expect(isOverdue({ done: false, dueDate: "2026-12-20" })).toBe(true);
    expect(isOverdue({ done: false, dueDate: "2026-12-21" })).toBe(false);
  });

  it("a due date reads short; the year only when it isn't this one", () => {
    expect(formatDueDate("2026-12-24", "2026-12-21", "en-US")).toBe("Dec 24");
    expect(formatDueDate("2027-01-03", "2026-12-21", "en-US")).toBe("Jan 3, 2027");
    expect(formatDueDate("2026-1-3", "2026-12-21", "en-US")).toBeNull();
    expect(formatDueDate(undefined, "2026-12-21", "en-US")).toBeNull();
  });
});

describe("tasks in a branch", () => {
  const today = "2026-12-21";
  const nodes = () => [
    idea("root"),
    idea("a", { task: { done: true } }),
    idea("a1", { task: { done: false, dueDate: "2026-12-01" } }), // overdue
    idea("b", { task: { done: false, dueDate: "2026-12-30" } }),
    idea("c"),
    idea("x", { task: { done: false, dueDate: "2026-01-01" } }), // only linked
    idea("d", { task: { done: true, dueDate: "2026-01-01" } }), // done late: not overdue
  ];
  const edges = () => [branch("root", "a"), branch("a", "a1"), branch("root", "b"), branch("root", "c"), link("root", "x"), branch("c", "d")];

  it("counts every task below an idea, not its own, not along links", () => {
    const tallies = getBranchTaskTallies(nodes(), edges(), today);
    expect(tallies.get("root")).toEqual({ total: 4, done: 2, overdue: 1 });
    expect(tallies.get("c")).toEqual({ total: 1, done: 1, overdue: 0 });
    expect(tallies.get("a")).toEqual({ total: 1, done: 0, overdue: 1 });
    expect(tallies.get("a1")).toEqual({ total: 0, done: 0, overdue: 0 });
    expect(tallies.get("x")).toEqual({ total: 0, done: 0, overdue: 0 });
  });

  it("one pass, kept until the ideas, the branches or the day change", () => {
    const n = nodes();
    const e = edges();
    const first = getBranchTaskTallies(n, e, today);
    expect(getBranchTaskTallies(n, e, today)).toBe(first);
    expect(getBranchTaskTallies([...n], e, today)).not.toBe(first);
    expect(getBranchTaskTallies(n, [...e], today)).not.toBe(first);
    // A month earlier nothing was overdue yet.
    expect(getBranchTaskTallies(n, e, "2026-11-21").get("root")).toEqual({ total: 4, done: 2, overdue: 0 });
  });

  it("a broken map with a loop still finishes, counting each task once", () => {
    const tallies = getBranchTaskTallies(
      [idea("p"), idea("q", { task: { done: true } }), idea("r", { task: { done: false } })],
      [branch("p", "q"), branch("q", "r"), branch("r", "q")],
      today,
    );
    expect(tallies.get("p")).toEqual({ total: 2, done: 1, overdue: 0 });
  });

  it("a very long chain doesn't run out of stack", () => {
    const n = Array.from({ length: 20_000 }, (_, i) => idea(`n${i}`, { task: { done: i % 2 === 0 } }));
    const e = n.slice(1).map((_, i) => branch(`n${i}`, `n${i + 1}`));
    expect(getBranchTaskTallies(n, e, today).get("n0")).toEqual({ total: 19_999, done: 9_999, overdue: 0 });
  });
});

describe("the tick box", () => {
  beforeEach(() => load([idea("a", { label: "စာမေးပွဲ Exams", task: { done: false, dueDate: "2026-12-30" } })]));

  function renderBox(props: Partial<Parameters<typeof TaskCheck>[0]> = {}) {
    const parent = { click: vi.fn(), dbl: vi.fn(), key: vi.fn() };
    render(
      <div onClick={parent.click} onDoubleClick={parent.dbl} onKeyDown={parent.key}>
        <TaskCheck nodeId="a" task={taskOf("a")!} readOnly={false} {...props} />
      </div>,
    );
    return parent;
  }

  it("ticks and unticks as one undo step each, without the click reaching the idea", () => {
    const parent = renderBox();
    const box = screen.getByRole("checkbox", { name: "Task not done" });
    expect(box.getAttribute("aria-checked")).toBe("false");
    expect(box.classList.contains("nodrag")).toBe(true);
    act(() => fireEvent.click(box));
    expect(taskOf("a")).toEqual({ done: true, dueDate: "2026-12-30" });
    expect(useHistoryStore.getState().past).toHaveLength(1);
    expect(parent.click).not.toHaveBeenCalled();
    act(() => st().undo());
    expect(taskOf("a")!.done).toBe(false);
  });

  it("a second click unticks it", () => {
    act(() => st().updateNodeTask("a", { done: true }));
    renderBox();
    act(() => fireEvent.click(screen.getByRole("checkbox", { name: "Task done" })));
    expect(taskOf("a")!.done).toBe(false);
  });

  it("a double-click doesn't rename; Enter/Space stay on the box, other keys don't", () => {
    const parent = renderBox();
    const box = screen.getByRole("checkbox");
    fireEvent.doubleClick(box);
    expect(parent.dbl).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter" });
    fireEvent.keyDown(box, { key: " " });
    expect(parent.key).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Delete" });
    expect(parent.key).toHaveBeenCalledTimes(1);
  });

  it("view-only: shows the task, can't tick it", () => {
    renderBox({ readOnly: true });
    const box = screen.getByRole("checkbox") as HTMLButtonElement;
    expect(box.disabled).toBe(true);
    fireEvent.click(box);
    expect(taskOf("a")!.done).toBe(false);
  });

  it("shows the due date; red with “Overdue” once its day is over", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 21, 9, 0));
    renderBox();
    const due = screen.getByText(formatDueDate("2026-12-30", "2026-12-21")!);
    expect(due.title).toMatch(/^Due /);
    expect(due.className).not.toMatch(/bg-destructive/);
    cleanup();
    vi.setSystemTime(new Date(2026, 11, 31, 9, 0));
    renderBox();
    const late = screen.getByText(formatDueDate("2026-12-30", "2026-12-31")!);
    expect(late.title).toMatch(/^Overdue — was due /);
    expect(late.className).toMatch(/bg-destructive/);
  });

  it("done shows in the app's colour — on a sticky, the paper's own text colour", () => {
    act(() => st().updateNodeTask("a", { done: true }));
    renderBox();
    expect(screen.getByRole("checkbox").className).toMatch(/text-primary/);
    cleanup();
    renderBox({ onPaper: true });
    expect(screen.getByRole("checkbox").className).not.toMatch(/text-primary/);
  });
});

describe("on the canvas", () => {
  const nodeTypes = { mindmapNode: MindmapNode };
  function renderCanvas(spies: { click?: () => void; dbl?: () => void } = {}) {
    const { nodes, edges } = st();
    return render(
      <ReactFlowProvider>
        <div style={{ width: 800, height: 600 }}>
          <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodeClick={spies.click} onNodeDoubleClick={spies.dbl} />
        </div>
      </ReactFlowProvider>,
    );
  }
  const boxIn = (root: ParentNode, id: string) => root.querySelector(`[data-id="${id}"] [role=checkbox]`) as HTMLElement | null;

  it("cards, stickies and text boxes show a tick box; pictures and files don't", () => {
    const task = { done: false };
    load([
      idea("card", { task }),
      idea("note", { sticky: true, task }, 200),
      idea("text", { textOnly: true, task }, 400),
      idea("pic", { imageOnly: true, task }, 600),
      idea("file", { fileOnly: true, task }, 800),
      idea("none", {}, 1000),
    ]);
    const view = renderCanvas();
    expect(["card", "note", "text", "pic", "file", "none"].map((id) => !!boxIn(view.container, id))).toEqual([
      true, true, true, false, false, false,
    ]);
  });

  it("done: the app's colour on a card, the paper's own on a sticky", () => {
    load([idea("card", { task: { done: true } }), idea("note", { sticky: true, task: { done: true } }, 300)]);
    const view = renderCanvas();
    expect(boxIn(view.container, "card")!.className).toMatch(/text-primary/);
    expect(boxIn(view.container, "note")!.className).not.toMatch(/text-primary/);
  });

  it("view-only: every kind shows its task but can't tick it", () => {
    const task = { done: false };
    load([idea("card", { task }), idea("note", { sticky: true, task }, 200), idea("text", { textOnly: true, task }, 400)], [], true);
    const view = renderCanvas();
    for (const id of ["card", "note", "text"]) {
      const box = boxIn(view.container, id) as HTMLButtonElement;
      expect(box.disabled).toBe(true);
      fireEvent.click(box);
      expect(taskOf(id)!.done).toBe(false);
    }
  });

  it("a sticky with a task keeps room along its bottom for it", () => {
    load([idea("with", { sticky: true, task: { done: false } }), idea("without", { sticky: true }, 300)]);
    const view = renderCanvas();
    const paper = (id: string) => view.container.querySelector(`[data-id="${id}"] .rounded-lg.p-4`)!;
    expect(paper("with").className.split(" ")).toContain("pb-8");
    expect(paper("without").className.split(" ")).not.toContain("pb-8");
  });

  it("ticking on the canvas changes the task without selecting or renaming the idea", () => {
    load([idea("card", { task: { done: false } })]);
    const click = vi.fn();
    const dbl = vi.fn();
    const view = renderCanvas({ click, dbl });
    act(() => fireEvent.click(boxIn(view.container, "card")!));
    fireEvent.doubleClick(boxIn(view.container, "card")!);
    expect(taskOf("card")!.done).toBe(true);
    expect(boxIn(view.container, "card")!.getAttribute("aria-checked")).toBe("true");
    expect(click).not.toHaveBeenCalled();
    expect(dbl).not.toHaveBeenCalled();
    expect(st().editingNodeId).toBeNull();
  });

  it("a folded branch shows done/total beside its count; open, it doesn't", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 21, 9, 0));
    load(
      [
        idea("root", { collapsed: true }),
        idea("a", { task: { done: true } }, 200),
        idea("b", { task: { done: false, dueDate: "2026-12-01" } }, 200, 100),
        idea("c", {}, 200, 200),
      ],
      [branch("root", "a"), branch("root", "b"), branch("root", "c")],
    );
    const view = renderCanvas();
    const tally = view.container.querySelector('[data-id="root"] [data-node-chrome="task-tally"]')!;
    expect(tally.getAttribute("aria-label")).toBe("1 of 2 tasks in this branch done — 1 overdue");
    expect(tally.textContent).toBe("1/2");
    expect(view.container.querySelector('[data-id="root"] [data-node-chrome="collapse"]')!.textContent).toBe("3");
    cleanup();

    act(() => st().toggleCollapsed("root"));
    const open = renderCanvas();
    expect(open.container.querySelector('[data-node-chrome="task-tally"]')).toBeNull();
  });

  it("a folded branch with no tasks shows just its count", () => {
    load([idea("root", { collapsed: true }), idea("a", {}, 200)], [branch("root", "a")]);
    const view = renderCanvas();
    expect(view.container.querySelector('[data-node-chrome="task-tally"]')).toBeNull();
  });
});

describe("the tally", () => {
  it("says it in words; one task; overdue in red", () => {
    render(<BranchTaskTally side="right" tally={{ total: 1, done: 1, overdue: 0 }} />);
    const one = screen.getByRole("img");
    expect(one.getAttribute("aria-label")).toBe("1 of 1 task in this branch done");
    expect(one.className).not.toMatch(/bg-destructive/);
    cleanup();
    render(<BranchTaskTally side="down" tally={{ total: 5, done: 2, overdue: 2 }} />);
    const late = screen.getByRole("img");
    expect(late.getAttribute("aria-label")).toBe("2 of 5 tasks in this branch done — 2 overdue");
    expect(late.className).toMatch(/bg-destructive/);
  });

  it.each([
    ["right", "right-0"],
    ["left", "left-0"],
    ["down", "top-full"],
    ["up", "top-0"],
  ] as const)("knot on the %s: placed clear of that side's “+”", (side, cls) => {
    render(<BranchTaskTally side={side} tally={{ total: 2, done: 1, overdue: 0 }} />);
    expect(screen.getByRole("img").className.split(" ")).toContain(cls);
  });
});
