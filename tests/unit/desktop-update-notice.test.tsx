import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

// 3-2: the desktop app's update toast (the page side of electron/update-check.js).
const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

import { DesktopUpdateNotice } from "@/components/desktop/desktop-update-notice";
import type { DesktopUpdate } from "@/types/desktop";

let announce: ((u: DesktopUpdate) => void) | null;
const bridge = {
  setFlushHandler: vi.fn(),
  onServerStatus: () => () => {},
  onUpdateAvailable: vi.fn((l: (u: DesktopUpdate) => void) => {
    announce = l;
    return () => {
      announce = null;
    };
  }),
  downloadUpdate: vi.fn(),
  skipUpdate: vi.fn(),
};

beforeEach(() => {
  toastMock.mockReset();
  vi.clearAllMocks();
  announce = null;
});
afterEach(() => {
  cleanup();
  delete window.mindmapDesktop;
});

describe("DesktopUpdateNotice", () => {
  it("a newer version: a toast that stays, with Download and Skip this version (each asks the app)", () => {
    window.mindmapDesktop = bridge;
    render(<DesktopUpdateNotice />);
    act(() => announce!({ version: "0.3.0" }));
    expect(toastMock).toHaveBeenCalledTimes(1);
    const [title, options] = toastMock.mock.calls[0] as [string, Record<string, { label: string; onClick: () => void }> & { duration: number; id: string; closeButton: boolean }];
    expect(title).toBe("Mindmap 0.3.0 is available");
    expect(options.duration).toBe(Infinity);
    expect(options.closeButton).toBe(true);
    expect(options.action.label).toBe("Download");
    expect(options.cancel.label).toBe("Skip this version");
    options.action.onClick();
    expect(bridge.downloadUpdate).toHaveBeenCalledTimes(1);
    options.cancel.onClick();
    expect(bridge.skipUpdate).toHaveBeenCalledTimes(1);
    // Announced again (the next day): the same toast, not a second one.
    act(() => announce!({ version: "0.3.0" }));
    expect(options.id).toEqual(expect.any(String));
    expect((toastMock.mock.calls[1] as [string, { id: string }])[1].id).toBe(options.id);
  });

  it("stops listening when it goes", () => {
    window.mindmapDesktop = bridge;
    const { unmount } = render(<DesktopUpdateNotice />);
    expect(announce).not.toBeNull();
    unmount();
    expect(announce).toBeNull();
  });

  it("a browser, or a desktop build from before: nothing", () => {
    expect(render(<DesktopUpdateNotice />).container.innerHTML).toBe("");
    window.mindmapDesktop = { setFlushHandler: vi.fn(), onServerStatus: () => () => {} };
    render(<DesktopUpdateNotice />);
    expect(toastMock).not.toHaveBeenCalled();
  });
});
