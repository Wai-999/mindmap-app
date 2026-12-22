"use client";

import { CheckSquare, Square } from "lucide-react";

import { useEditorStore } from "@/store/editor-store";
import { formatDueDate, isOverdue, localDateKey, type TaskTally } from "@/lib/mindmap/tasks";
import { cn } from "@/lib/utils";
import type { MindmapNodeData } from "@/types/mindmap";

// An idea's task, ticked right on the canvas (2b-12). Ticking neither drags (nodrag),
// selects (the click stops here) nor renames (nor the double-click) the idea, and
// Enter/Space on the box don't reach the canvas shortcuts (new idea, pan).

type Task = NonNullable<MindmapNodeData["task"]>;

export function toggleTask(nodeId: string) {
  const s = useEditorStore.getState();
  const task = s.nodes.find((n) => n.id === nodeId)?.data.task;
  if (task) s.updateNodeTask(nodeId, { ...task, done: !task.done });
}

const stop = (e: { stopPropagation(): void }) => e.stopPropagation();

export function TaskCheck({
  nodeId,
  task,
  readOnly,
  onPaper = false,
  className,
}: {
  nodeId: string;
  task: Task;
  readOnly: boolean;
  /** On a sticky note: keeps the paper's own readable text colour when done. */
  onPaper?: boolean;
  className?: string;
}) {
  const today = localDateKey();
  const overdue = isOverdue(task, today);
  const due = formatDueDate(task.dueDate, today);
  const Icon = task.done ? CheckSquare : Square;
  return (
    <span className={cn("inline-flex items-center gap-1", className)}>
      <button
        type="button"
        role="checkbox"
        aria-checked={task.done}
        aria-label={task.done ? "Task done" : "Task not done"}
        title={readOnly ? undefined : task.done ? "Mark as not done" : "Mark as done"}
        disabled={readOnly}
        data-node-chrome="task"
        className={cn(
          "nodrag nopan -m-1 rounded p-1 enabled:cursor-pointer enabled:hover:bg-black/10 dark:enabled:hover:bg-white/10",
          task.done && !onPaper && "text-primary",
        )}
        onDoubleClick={stop}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") stop(e);
        }}
        onClick={(e) => {
          e.stopPropagation();
          toggleTask(nodeId);
        }}
      >
        <Icon className="size-3" />
      </button>
      {due && (
        <span
          className={cn("text-[10px] leading-none", overdue && "bg-destructive rounded px-1 py-0.5 font-medium text-white")}
          title={overdue ? `Overdue — was due ${due}` : `Due ${due}`}
        >
          {due}
        </span>
      )}
    </span>
  );
}

// Where the folded branch's tally sits: under a side knot, beside a top/bottom one
// (the "+" on the knot's side already sits just past it).
const TALLY_POSITION = {
  right: "right-0 translate-x-1/2 top-[calc(50%+15px)]",
  left: "left-0 -translate-x-1/2 top-[calc(50%+15px)]",
  down: "top-full -translate-y-1/2 left-[calc(50%+15px)]",
  up: "top-0 -translate-y-1/2 left-[calc(50%+15px)]",
} as const;

/** "2/5" beside a folded branch's count: how many of the tasks inside are done. */
export function BranchTaskTally({ side, tally }: { side: keyof typeof TALLY_POSITION; tally: TaskTally }) {
  const label =
    `${tally.done} of ${tally.total} ${tally.total === 1 ? "task" : "tasks"} in this branch done` +
    (tally.overdue > 0 ? ` — ${tally.overdue} overdue` : "");
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      data-node-chrome="task-tally"
      className={cn(
        "pointer-events-auto absolute z-30 flex items-center gap-0.5 rounded-full border px-1.5 py-px text-[10px] font-semibold whitespace-nowrap shadow-elev-1",
        TALLY_POSITION[side],
        tally.overdue > 0 ? "bg-destructive border-destructive text-white" : "bg-background text-muted-foreground",
      )}
    >
      <CheckSquare className="size-2.5" />
      {tally.done}/{tally.total}
    </span>
  );
}
