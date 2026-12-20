import { describe, it, expect, afterEach, beforeAll, vi } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";

const setTheme = vi.fn();
let currentTheme: string | undefined = "system";

vi.mock("next-themes", () => ({
  useTheme: () => ({ theme: currentTheme, resolvedTheme: "light", setTheme }),
}));

import { ThemeToggle, THEME_OPTIONS } from "@/components/theme/theme-toggle";

// Radix menus measure their trigger through floating-ui, which needs these in jsdom.
beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
});

function openMenu() {
  const trigger = screen.getByRole("button", { name: "Theme" });
  // jsdom has no PointerEvent (Radix's mouse path checks event.button), so open
  // it the keyboard way — the same path a keyboard user takes.
  act(() => {
    fireEvent.keyDown(trigger, { key: "Enter" });
  });
}

describe("ThemeToggle", () => {
  afterEach(() => {
    cleanup();
    setTheme.mockClear();
    currentTheme = "system";
  });

  it("offers exactly Light, Dark and System", () => {
    expect(THEME_OPTIONS.map((o) => o.value)).toEqual(["light", "dark", "system"]);
    render(<ThemeToggle />);
    openMenu();
    const items = screen.getAllByRole("menuitemradio");
    expect(items.map((i) => i.textContent)).toEqual(["Light", "Dark", "System"]);
  });

  it("marks the stored choice — System included — not just what's on screen", () => {
    render(<ThemeToggle />);
    openMenu();
    expect(screen.getByRole("menuitemradio", { name: "System" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("menuitemradio", { name: "Light" })).toHaveAttribute("aria-checked", "false");
  });

  it("choosing System calls setTheme('system')", () => {
    currentTheme = "dark";
    render(<ThemeToggle />);
    openMenu();
    expect(screen.getByRole("menuitemradio", { name: "Dark" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("menuitemradio", { name: "System" }));
    expect(setTheme).toHaveBeenCalledWith("system");
  });

  it("choosing Dark calls setTheme('dark')", () => {
    render(<ThemeToggle />);
    openMenu();
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Dark" }));
    expect(setTheme).toHaveBeenCalledWith("dark");
  });
});
