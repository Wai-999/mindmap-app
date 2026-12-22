import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, render } from "@testing-library/react";

// 3w-4: your own avatar shows your initial as a reader sees it — a whole Burmese syllable,
// set small enough to stay inside its circle.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock("next-auth/react", () => ({ signOut: () => {} }));
const { UserMenu } = await import("@/components/auth/user-menu");

afterEach(() => cleanup());
const avatarText = (container: HTMLElement) => container.querySelector('[data-slot="avatar-fallback"]') as HTMLElement;

describe("UserMenu's avatar", () => {
  it("a Burmese name: its first syllable, set smaller", () => {
    const { container } = render(<UserMenu user={{ name: "ကျော်ဇော Kyaw", email: "k@example.com" }} />);
    expect(avatarText(container).textContent).toBe("ကျော်");
    expect(avatarText(container).className).toContain("text-[10px]");
  });

  it("a Latin name: one letter, the usual size; no name: the email's", () => {
    const { container, unmount } = render(<UserMenu user={{ name: "wai yan", email: "w@example.com" }} />);
    expect(avatarText(container).textContent).toBe("W");
    expect(avatarText(container).className).not.toContain("text-[10px]");
    unmount();
    const other = render(<UserMenu user={{ name: null, email: "zed@example.com" }} />);
    expect(avatarText(other.container).textContent).toBe("Z");
  });
});
