import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

vi.mock("@/components/editor/collab/presence-avatars", () => ({ PresenceAvatars: () => <div data-testid="presence-avatars" /> }));

import { SharedViewBanner } from "@/components/shared-view/shared-view-banner";
import { useEditorStore } from "@/store/editor-store";

// 3w-2: the shared page's title follows a collaborator's rename, not just the title the
// page was opened with.
describe("SharedViewBanner", () => {
  beforeEach(() => useEditorStore.setState({ title: "" }));
  afterEach(() => cleanup());

  it("the map's title as it is now", () => {
    render(<SharedViewBanner title="ခရီး Trip" permission="VIEW" endpoint="/api/shared/tok" />);
    expect(screen.getByText("ခရီး Trip")).toBeTruthy(); // before the map has loaded
    act(() => useEditorStore.setState({ title: "ခရီးစဉ် Trip plan" }));
    expect(screen.getByText("ခရီးစဉ် Trip plan")).toBeTruthy();
    expect(screen.queryByText("ခရီး Trip")).toBeNull();
  });

  // 3w-4: a visitor sees who else has the map open, like the owner does.
  it("shows who else has the map open", () => {
    render(<SharedViewBanner title="ခရီး Trip" permission="VIEW" endpoint="/api/shared/tok" />);
    expect(screen.getByTestId("presence-avatars")).toBeTruthy();
  });
});
