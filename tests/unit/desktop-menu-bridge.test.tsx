import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { ComponentProps } from "react";
import { render, screen, cleanup, act, waitFor } from "@testing-library/react";

import type { DesktopMenuCommand } from "@/types/desktop";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));

const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

const order = vi.hoisted(() => [] as string[]);
const flushNow = vi.hoisted(() => vi.fn());
vi.mock("@/store/autosave", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/store/autosave")>()),
  flushNow,
}));

// Counts renders of the shortcuts list, to see that a browser never loads it.
const dialogRenders = vi.hoisted(() => ({ count: 0 }));
vi.mock("@/components/editor/toolbar/keyboard-shortcuts-dialog", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/components/editor/toolbar/keyboard-shortcuts-dialog")>();
  return {
    ...real,
    KeyboardShortcutsDialog: (props: NonNullable<ComponentProps<typeof real.KeyboardShortcutsDialog>>) => {
      dialogRenders.count++;
      const Real = real.KeyboardShortcutsDialog;
      return <Real {...props} />;
    },
  };
});

import { DesktopMenuBridge } from "@/components/desktop/desktop-menu-bridge";
import { KeyboardShortcutsDialog } from "@/components/editor/toolbar/keyboard-shortcuts-dialog";
import { OPEN_SHORTCUTS_EVENT } from "@/components/editor/keyboard/shortcut-events";

let send: ((command: DesktopMenuCommand) => void) | null;
const unsubscribe = vi.fn();

function desktop(withMenu = true) {
  window.mindmapDesktop = {
    setFlushHandler: () => {},
    onServerStatus: () => () => {},
    ...(withMenu
      ? {
          onMenuCommand: (listener: (command: DesktopMenuCommand) => void) => {
            send = listener;
            return unsubscribe;
          },
        }
      : {}),
  };
}

function json(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as Response;
}

beforeEach(() => {
  send = null;
  order.length = 0;
  vi.clearAllMocks();
  flushNow.mockImplementation(async () => {
    order.push("flush");
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      order.push("create");
      return json({ id: "new1" });
    }),
  );
});

afterEach(() => {
  cleanup();
  delete window.mindmapDesktop;
  vi.unstubAllGlobals();
});

async function command(c: DesktopMenuCommand) {
  await act(async () => {
    send!(c);
  });
}

describe("desktop menu bridge (2b-17)", () => {
  it("in a browser: nothing at all (the shortcuts list isn't even loaded)", async () => {
    dialogRenders.count = 0;
    const { container } = render(<DesktopMenuBridge />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(container.innerHTML).toBe("");
    desktop(false); // an older desktop build without menu commands
    cleanup();
    expect(render(<DesktopMenuBridge />).container.innerHTML).toBe("");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(dialogRenders.count).toBe(0);
    // In the desktop app it is there (closed until asked for).
    cleanup();
    desktop();
    render(<DesktopMenuBridge />);
    await waitFor(() => expect(dialogRenders.count).toBeGreaterThan(0));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("New Map saves the open map first, then opens a new blank one", async () => {
    desktop();
    render(<DesktopMenuBridge />);
    await command("new-map");
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/mindmap/new1"));
    expect(order).toEqual(["flush", "create"]);
    const [url, init] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/mindmaps");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({});
  });

  it("a second ⌘N while the first is on its way makes no second map", async () => {
    desktop();
    let answer!: (r: Response) => void;
    vi.mocked(fetch).mockImplementationOnce(() => new Promise<Response>((r) => (answer = r)));
    render(<DesktopMenuBridge />);
    await command("new-map");
    await command("new-map"); // the first is still waiting for the server
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => answer(json({ id: "new1" })));
    await waitFor(() => expect(nav.push).toHaveBeenCalledTimes(1));
    expect(fetch).toHaveBeenCalledTimes(1);
    await command("new-map"); // once done, it works again
    await waitFor(() => expect(nav.push).toHaveBeenCalledTimes(2));
  });

  it("if creating fails it says so, stays put, and can be tried again", async () => {
    desktop();
    vi.mocked(fetch).mockResolvedValueOnce(json({}, 500));
    render(<DesktopMenuBridge />);
    await command("new-map");
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Couldn't create the map. Please try again."));
    expect(nav.push).not.toHaveBeenCalled();
    await command("new-map");
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/mindmap/new1"));
  });

  it("if saving the open map fails, no new map is made", async () => {
    desktop();
    flushNow.mockRejectedValueOnce(new Error("offline"));
    render(<DesktopMenuBridge />);
    await command("new-map");
    await waitFor(() => expect(toastMock.error).toHaveBeenCalled());
    expect(fetch).not.toHaveBeenCalled();
  });

  it("Keyboard Shortcuts outside a map opens the list", async () => {
    desktop();
    render(<DesktopMenuBridge />);
    await command("shortcuts");
    expect(await screen.findByRole("dialog", { name: "Keyboard shortcuts" })).toBeTruthy();
  });

  it("…and in a map, the map's own list opens — only that one", async () => {
    desktop();
    render(
      <>
        <KeyboardShortcutsDialog showTrigger={false} />
        <DesktopMenuBridge />
      </>,
    );
    await command("shortcuts");
    await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
    // Give the bridge's own (lazily loaded) copy time to show up if it were opening.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });

  it("stops listening when it goes", () => {
    desktop();
    render(<DesktopMenuBridge />).unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});

describe("Keyboard shortcuts event", () => {
  it("a dialog that opens on it cancels it, so the sender knows", () => {
    render(<KeyboardShortcutsDialog showTrigger={false} />);
    let notTaken = true;
    act(() => {
      notTaken = window.dispatchEvent(new Event(OPEN_SHORTCUTS_EVENT, { cancelable: true }));
    });
    expect(notTaken).toBe(false);
    expect(screen.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeTruthy();
  });

  it("openOnShortcutEvent={false}: opens only when told to", () => {
    render(<KeyboardShortcutsDialog showTrigger={false} openOnShortcutEvent={false} />);
    let notTaken = false;
    act(() => {
      notTaken = window.dispatchEvent(new Event(OPEN_SHORTCUTS_EVENT, { cancelable: true }));
    });
    expect(notTaken).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
