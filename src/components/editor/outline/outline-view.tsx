"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ChevronRight, Plus } from "lucide-react";
import { useShallow } from "zustand/react/shallow";

import { useEditorStore } from "@/store/editor-store";
import { getRootNodes } from "@/lib/mindmap/tree-utils";
import { hierarchyIndex, nodeById } from "@/lib/mindmap/graph-index";

const NO_CHILDREN: readonly string[] = [];
import { visibleOutlineIds } from "@/lib/mindmap/outline-ops";
import { deleteNodesOnlyWithUndo } from "@/lib/mindmap/delete-with-undo";
import { cn } from "@/lib/utils";
import { myanmarTextProps } from "@/lib/i18n/script";
import { Button } from "@/components/ui/button";

// Which row should hold the caret next. A row that moves in the tree (Tab, Shift+Tab,
// Alt+arrows) is a new element, so it picks the request up when it mounts.
type FocusRequest = { id: string; seq: number; handled?: boolean };
const OutlineFocus = createContext<{ request: FocusRequest | null; focus: (id: string) => void }>({
  request: null,
  focus: () => {},
});

function OutlineRow({ nodeId, depth }: { nodeId: string; depth: number }) {
  const storedLabel = useEditorStore((s) => nodeById(s.nodes).get(nodeId)?.data.label ?? "");
  const collapsed = useEditorStore((s) => nodeById(s.nodes).get(nodeId)?.data.collapsed ?? false);
  // The index's list is new whenever the lines change at all — useShallow keeps the row
  // from re-rendering (and React's "getSnapshot should be cached" guard quiet) unless
  // this idea's own children did.
  const childIds = useEditorStore(useShallow((s) => hierarchyIndex(s.edges).childrenOf.get(nodeId) ?? NO_CHILDREN));
  const selected = useEditorStore((s) => s.selectedNodeId === nodeId);
  const readOnly = useEditorStore((s) => s.readOnly);
  const selectNode = useEditorStore((s) => s.selectNode);
  const updateNodeLabel = useEditorStore((s) => s.updateNodeLabel);
  const toggleCollapsed = useEditorStore((s) => s.toggleCollapsed);
  const { request, focus } = useContext(OutlineFocus);

  // Reflects the live store value whenever this row isn't focused (so undo/remote
  // collaborator edits always show up immediately) and only diverges locally while
  // the user is actively typing, committing once on blur — same shape as the canvas
  // node's contentEditable, just without the DOM-focus complexity that needs.
  const [draft, setDraft] = useState(storedLabel);
  const [isFocused, setIsFocused] = useState(false);
  const displayValue = isFocused ? draft : storedLabel;
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!request || request.handled || request.id !== nodeId || !inputRef.current) return;
    request.handled = true;
    const input = inputRef.current;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }, [request, nodeId]);

  // Typing is saved before any structural key, so it rides along as its own step.
  const commitDraft = () => {
    if (isFocused && draft !== storedLabel) updateNodeLabel(nodeId, draft);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // Burmese (and other) input methods compose with Enter/arrows — leave them be.
    if (e.nativeEvent.isComposing || e.keyCode === 229 || readOnly) return;
    const store = useEditorStore.getState();
    const mod = e.metaKey || e.ctrlKey;

    // Undo/redo the map (not just this box's text) once nothing is being typed.
    if (mod && (e.key.toLowerCase() === "z" || (e.key.toLowerCase() === "y" && e.ctrlKey)) && draft === storedLabel) {
      e.preventDefault();
      if (e.key.toLowerCase() === "y" || e.shiftKey) store.redo();
      else store.undo();
      return;
    }

    if (e.key === "Enter" && !e.shiftKey && !mod) {
      e.preventDefault();
      commitDraft();
      const newId = store.addSiblingNode(nodeId);
      // The canvas isn't showing: don't leave the new idea open for editing there.
      useEditorStore.getState().setEditingNode(null);
      if (newId) focus(newId);
      return;
    }

    if (e.key === "Tab") {
      e.preventDefault();
      commitDraft();
      const moved = e.shiftKey ? store.outdentNode(nodeId) : store.indentNode(nodeId);
      if (moved) focus(nodeId);
      return;
    }

    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      commitDraft();
      if (store.moveSibling(nodeId, e.key === "ArrowUp" ? "up" : "down")) focus(nodeId);
      return;
    }

    if (!e.altKey && !mod && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      const rows = visibleOutlineIds(store.nodes, store.edges);
      const to = rows[rows.indexOf(nodeId) + (e.key === "ArrowUp" ? -1 : 1)];
      if (to) {
        e.preventDefault();
        focus(to);
      }
      return;
    }

    // Backspace in an empty row deletes just that idea (what hangs off it moves up),
    // and the caret goes to the row above.
    if (e.key === "Backspace" && draft === "" && storedLabel === "") {
      e.preventDefault();
      const rows = visibleOutlineIds(store.nodes, store.edges);
      const above = rows[rows.indexOf(nodeId) - 1] ?? rows[rows.indexOf(nodeId) + 1];
      // A locked idea stays (3-1): the toast says so, and the caret stays with it.
      if (deleteNodesOnlyWithUndo([nodeId]).removed > 0 && above) focus(above);
    }
  };

  return (
    <li>
      <div
        className={cn(
          "hover:bg-accent flex items-center gap-1.5 rounded-md py-1 pr-2",
          selected && "bg-accent",
        )}
        style={{ paddingLeft: `${depth * 1.25 + 0.5}rem` }}
        onClick={() => selectNode(nodeId)}
      >
        {childIds.length > 0 ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleCollapsed(nodeId);
            }}
            className="text-muted-foreground shrink-0"
            aria-label={collapsed ? "Expand branch" : "Collapse branch"}
          >
            <ChevronRight className={cn("size-3.5 transition-transform", !collapsed && "rotate-90")} />
          </button>
        ) : (
          <span className="size-3.5 shrink-0" />
        )}
        <input
          ref={inputRef}
          value={displayValue}
          disabled={readOnly}
          placeholder="Empty idea"
          onFocus={() => {
            setDraft(storedLabel);
            setIsFocused(true);
            selectNode(nodeId);
          }}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            setIsFocused(false);
            if (draft !== storedLabel) updateNodeLabel(nodeId, draft);
          }}
          onKeyDown={onKeyDown}
          aria-label="Idea"
          lang={myanmarTextProps(displayValue).lang}
          className={cn("min-w-0 flex-1 bg-transparent text-sm outline-none", myanmarTextProps(displayValue).className)}
        />
      </div>
      {!collapsed && childIds.length > 0 && (
        <ul>
          {childIds.map((childId) => (
            <OutlineRow key={childId} nodeId={childId} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}

// Alternate, list-based view of the same content the canvas renders. Keys, as in a
// document outline: Enter adds the next idea, Tab / Shift+Tab move one level in /
// out, Alt+Up/Down reorder, Backspace on an empty row removes it, Up/Down move.
export function OutlineView() {
  const rootIds = useEditorStore(
    useShallow((s) => getRootNodes(s.nodes, s.edges).map((n) => n.id)),
  );
  const readOnly = useEditorStore((s) => s.readOnly);
  const [request, setRequest] = useState<FocusRequest | null>(null);
  const focus = useCallback((id: string) => setRequest((r) => ({ id, seq: (r?.seq ?? 0) + 1 })), []);

  if (rootIds.length === 0) {
    return (
      <div className="text-muted-foreground flex h-full flex-col items-center justify-center gap-3 text-sm">
        No ideas yet.
        {!readOnly && (
          <OutlineFocus.Provider value={{ request, focus }}>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const id = useEditorStore.getState().addRootNode();
                useEditorStore.getState().setEditingNode(null);
                if (id) focus(id);
              }}
            >
              <Plus className="size-4" /> Add your first idea
            </Button>
          </OutlineFocus.Provider>
        )}
      </div>
    );
  }

  return (
    <OutlineFocus.Provider value={{ request, focus }}>
      <div className="h-full overflow-y-auto p-4">
        <ul className="space-y-0.5" aria-label="Outline">
          {rootIds.map((rootId) => (
            <OutlineRow key={rootId} nodeId={rootId} depth={0} />
          ))}
        </ul>
        {!readOnly && (
          <p className="text-muted-foreground mt-4 px-2 text-xs">
            Enter adds an idea · Tab / Shift+Tab move it in / out · Alt+↑↓ reorder
          </p>
        )}
      </div>
    </OutlineFocus.Provider>
  );
}
