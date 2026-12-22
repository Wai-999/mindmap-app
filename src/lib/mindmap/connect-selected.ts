import { toast } from "sonner";

import { useEditorStore } from "@/store/editor-store";
import { blockerMessage } from "@/lib/mindmap/connections";

// Shared by the L key, the multi-select pill's Connect button and Insert ▸
// Connection line, so all three report the same way: a count with Undo, or why
// nothing happened.
export function connectSelectedWithToast(): number {
  const store = useEditorStore.getState();
  if (store.selectedNodeIds.length < 2) {
    toast("Select two or more ideas to connect them");
    return 0;
  }
  const count = store.connectSelectedNodes();
  if (count === 0) {
    toast("Those ideas are already connected");
    return 0;
  }
  toast(count === 1 ? "Connection added" : `${count} connections added`, {
    action: { label: "Undo", onClick: () => useEditorStore.getState().undo() },
  });
  return count;
}

// Connect mode (2b-2): the idea clicked while connecting. Links it with Undo, or
// says why not (clicking the idea itself just ends connect mode, quietly).
export function connectToWithToast(targetId: string): string | null {
  const result = useEditorStore.getState().connectTo(targetId);
  if (result.edgeId) {
    toast("Connection added", {
      action: { label: "Undo", onClick: () => useEditorStore.getState().undo() },
    });
    return result.edgeId;
  }
  if (result.blocked && result.blocked !== "same") toast(blockerMessage(result.blocked));
  return null;
}
