import type { MindmapEdge, MindmapNode, MindmapNodeData } from "@/types/mindmap";
import { isHierarchyEdge } from "@/lib/mindmap/tree-utils";

// Tasks on the canvas (2b-12): ticking them where they are, what's overdue, and how
// many are done inside a folded branch.

type Task = NonNullable<MindmapNodeData["task"]>;

const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Today where the user is, as YYYY-MM-DD — the form a due date is picked and saved
 * in. Not toISOString(), which is the date in London: east of it a task due
 * yesterday would still count as today for part of the morning, west of it a task
 * due today would turn overdue in the evening.
 */
export function localDateKey(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/** Not done, and its due day is over where the user is. Due today isn't overdue. */
export function isOverdue(task: Task | undefined, today: string = localDateKey()): boolean {
  if (!task || task.done || !task.dueDate || !DATE_KEY.test(task.dueDate)) return false;
  return task.dueDate < today;
}

/** A due date as a short local label ("Dec 24"; "Jan 3, 2027" in another year), or null. */
export function formatDueDate(dueDate: string | undefined, today: string = localDateKey(), locale?: string): string | null {
  const match = dueDate ? DATE_KEY.exec(dueDate) : null;
  if (!match) return null;
  const [, y, m, d] = match;
  const date = new Date(Number(y), Number(m) - 1, Number(d));
  const sameYear = today.slice(0, 4) === y;
  return date.toLocaleDateString(locale, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}

export interface TaskTally {
  /** Tasks in the branch below the idea (not its own). */
  total: number;
  done: number;
  overdue: number;
}

const cache = new WeakMap<MindmapNode[], WeakMap<MindmapEdge[], { today: string; tallies: Map<string, TaskTally> }>>();

/**
 * For every idea, the tasks in its branch below it — counted in one pass over the
 * whole map and kept until the ideas, the branches or the day change, so each idea
 * on the canvas only looks its own up. Links don't count as branches; a broken map
 * with a loop still finishes.
 */
export function getBranchTaskTallies(nodes: MindmapNode[], edges: MindmapEdge[], today: string = localDateKey()): Map<string, TaskTally> {
  let byEdges = cache.get(nodes);
  if (!byEdges) {
    byEdges = new WeakMap();
    cache.set(nodes, byEdges);
  }
  const hit = byEdges.get(edges);
  if (hit && hit.today === today) return hit.tallies;

  const tasks = new Map<string, Task>();
  for (const n of nodes) if (n.data.task) tasks.set(n.id, n.data.task);
  const children = new Map<string, string[]>();
  for (const e of edges) {
    if (!isHierarchyEdge(e)) continue;
    const list = children.get(e.source);
    if (list) list.push(e.target);
    else children.set(e.source, [e.target]);
  }

  // Children before parents (iterative, so a very deep branch can't overflow the stack).
  const tallies = new Map<string, TaskTally>();
  const started = new Set<string>();
  for (const n of nodes) {
    const stack = [n.id];
    while (stack.length > 0) {
      const id = stack[stack.length - 1];
      if (!started.has(id)) {
        started.add(id);
        for (const child of children.get(id) ?? []) if (!started.has(child)) stack.push(child);
        continue;
      }
      stack.pop();
      if (tallies.has(id)) continue;
      const tally = { total: 0, done: 0, overdue: 0 };
      for (const child of children.get(id) ?? []) {
        // Every child is counted before its parent, so one that isn't yet is further
        // up a loop (a broken map): leaving it out counts each task once.
        const below = tallies.get(child);
        if (!below) continue;
        const own = tasks.get(child);
        if (own) {
          tally.total += 1;
          if (own.done) tally.done += 1;
          else if (isOverdue(own, today)) tally.overdue += 1;
        }
        tally.total += below.total;
        tally.done += below.done;
        tally.overdue += below.overdue;
      }
      tallies.set(id, tally);
    }
  }

  byEdges.set(edges, { today, tallies });
  return tallies;
}
