import { describe, it, expect, afterEach, beforeAll } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { Position, ReactFlow, ReactFlowProvider } from "@xyflow/react";
import type { ComponentProps } from "react";

import { MindmapNode } from "@/components/editor/nodes/mindmap-node";
import { MindmapEdge as MindmapEdgeView } from "@/components/editor/edges/mindmap-edge";
import { SHAPE_OUTLINE } from "@/lib/export/sketch";
import { useEditorStore } from "@/store/editor-store";
import type { AttachmentRecord, MindmapEdge, MindmapNode as MindmapNodeType, MindmapNodeData } from "@/types/mindmap";

// 2b-19: what each idea and line reads through the shared index shows the same as
// before — the right file for the picture and the size, the whole folded branch
// counted, and a line in its parent's colour.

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
afterEach(cleanup);

function idea(id: string, data: Partial<MindmapNodeData> = {}, x = 0): MindmapNodeType {
  return { id, type: "mindmapNode", position: { x, y: 0 }, measured: { width: 150, height: 44 }, data: { label: id, ...data } };
}
const branch = (source: string, target: string): MindmapEdge => ({ id: `${source}-${target}`, type: "mindmapEdge", source, target });
const file = (id: string, nodeId: string, mimeType: string, size: number): AttachmentRecord => ({ id, nodeId, name: id, url: `/u/${id}`, size, mimeType });

function load(nodes: MindmapNodeType[], edges: MindmapEdge[], attachments: AttachmentRecord[] = []) {
  useEditorStore.getState().loadMindmap({ id: "m", title: "t", nodes, edges, updatedAt: "2024-01-01T00:00:00.000Z" });
  useEditorStore.getState().setAttachments(attachments);
}
const nodeTypes = { mindmapNode: MindmapNode };
function renderCanvas() {
  const { nodes, edges } = useEditorStore.getState();
  return render(
    <ReactFlowProvider>
      <div style={{ width: 800, height: 600 }}>
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} />
      </div>
    </ReactFlowProvider>,
  );
}
const inNode = (root: ParentNode, id: string) => root.querySelector(`[data-id="${id}"]`)!;

describe("an idea's own details, through the index", () => {
  it("folded: the knot counts every idea tucked away, grandchildren too", () => {
    load(
      [idea("ခရီး", { collapsed: true }), idea("Budget", {}, 200), idea("Visa", {}, 200), idea("Hotel", {}, 400)],
      [branch("ခရီး", "Budget"), branch("ခရီး", "Visa"), branch("Budget", "Hotel")],
    );
    const view = renderCanvas();
    const knot = inNode(view.container, "ခရီး").querySelector('[data-node-chrome="collapse"]')!;
    expect(knot.getAttribute("aria-label")).toBe("Expand branch");
    expect(knot.textContent).toBe("3");
  });

  it("the picture on a card is its first picture, even after a document", () => {
    load([idea("card")], [], [file("doc.pdf", "card", "application/pdf", 10), file("pic.png", "card", "image/png", 20), file("pic2.png", "card", "image/png", 30)]);
    const view = renderCanvas();
    const srcs = [...inNode(view.container, "card").querySelectorAll("img")].map((img) => img.getAttribute("src"));
    expect(srcs).toContain("/u/pic.png");
    expect(srcs).not.toContain("/u/doc.pdf");
    expect(srcs).not.toContain("/u/pic2.png");
  });

  it("a file idea shows its own file's size", () => {
    load([idea("report.pdf", { fileOnly: true })], [], [file("report", "report.pdf", "application/pdf", 2048)]);
    const view = renderCanvas();
    expect(inNode(view.container, "report.pdf").textContent).toContain("2.0 KB");
  });
});

describe("a shape's outline, as the thumbnail sketch finds it", () => {
  it("a diamond's polygon and an ellipse's ellipse are found in the card; a plain card has none", () => {
    load([idea("diamond", { shape: "diamond" }), idea("ellipse", { shape: "ellipse" }, 200), idea("plain", {}, 400)], []);
    const view = renderCanvas();
    const outline = (id: string) => inNode(view.container, id).firstElementChild!.querySelector(SHAPE_OUTLINE)?.localName ?? null;
    expect([outline("diamond"), outline("ellipse"), outline("plain")]).toEqual(["polygon", "ellipse", null]);
  });
});

describe("a line's colour, through the index", () => {
  function renderLine(source: string, target: string) {
    const props = {
      id: `${source}-${target}`,
      source,
      target,
      sourceX: 0,
      sourceY: 0,
      targetX: 200,
      targetY: 0,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
    } as unknown as ComponentProps<typeof MindmapEdgeView>;
    const view = render(
      <ReactFlowProvider>
        <svg>
          <MindmapEdgeView {...props} />
        </svg>
      </ReactFlowProvider>,
    );
    return (view.container.querySelector("path.react-flow__edge-path") as SVGPathElement).style.stroke;
  }

  it("a branch line takes its parent's colour", () => {
    load([idea("parent", { color: "#22c55e" }), idea("child", { color: "#f97316" }, 200)], [branch("parent", "child")]);
    expect(renderLine("parent", "child")).toBe("#22c55e");
  });
});
