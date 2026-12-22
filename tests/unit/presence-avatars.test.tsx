import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { collaboratorColor } from "@/lib/liveblocks/collaborator";

// 3w-4 (C38-A): each person in their own colour (from their id: the same in every tab),
// with an initial a reader recognises — a whole Burmese syllable, a whole emoji.

type Other = { connectionId: number; id?: string; presence: { name: string; color: string } };
const state = vi.hoisted(() => ({ others: [] as Other[] }));
vi.mock("@/store/liveblocks-store", () => ({
  useLiveblocksStore: (selector: (s: { liveblocks: { others: Other[] } }) => unknown) => selector({ liveblocks: { others: state.others } }),
}));
const { PresenceAvatars } = await import("@/components/editor/collab/presence-avatars");

afterEach(() => {
  cleanup();
  state.others = [];
});

const person = (connectionId: number, name: string, id?: string): Other => ({ connectionId, id, presence: { name, color: "#000000" } });
const background = (el: Element) => (el as HTMLElement).style.backgroundColor;
const rgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;

describe("PresenceAvatars", () => {
  it("no one else here: nothing", () => {
    const { container } = render(<PresenceAvatars />);
    expect(container.innerHTML).toBe("");
  });

  it("each person: their initial, their name on hover, their colour from their id", () => {
    state.others = [person(1, "ကျော်ဇော", "u-kyaw"), person(2, "😀 Ann", "anon:tok:g1"), person(3, "", "anon:tok:g2")];
    render(<PresenceAvatars />);
    const kyaw = screen.getByText("ကျော်");
    expect(kyaw.closest("[title]")?.getAttribute("title")).toBe("ကျော်ဇော");
    expect(background(kyaw)).toBe(rgb(collaboratorColor("u-kyaw")));
    expect(screen.getByText("😀")).toBeTruthy();
    expect(screen.getByTitle("Guest").textContent).toBe("G"); // no name yet
    expect(kyaw.className).toContain("text-[9px]"); // a syllable, set to fit its circle
    expect(screen.getByText("G").className).toContain("text-[11px]");
  });

  it("circles overlap — except with a Burmese syllable, whose end the next circle would hide", () => {
    state.others = [person(1, "Ada", "u1"), person(2, "Grace", "u2")];
    const { unmount } = render(<PresenceAvatars />);
    expect(screen.getByTestId("presence-avatars").className).toContain("-space-x-2");
    unmount();
    state.others = [person(1, "ကျော်ဇော", "u1"), person(2, "Grace", "u2")];
    render(<PresenceAvatars />);
    expect(screen.getByTestId("presence-avatars").className).not.toContain("-space-x-2");
  });

  it("the same person in two tabs: the same colour", () => {
    state.others = [person(1, "Ada", "u-ada"), person(7, "Ada", "u-ada")];
    render(<PresenceAvatars />);
    const [a, b] = screen.getAllByText("A");
    expect(background(a)).toBe(background(b));
  });

  it("more than four: four, then +N", () => {
    state.others = Array.from({ length: 6 }, (_, i) => person(i, `P${i}`, `u${i}`));
    render(<PresenceAvatars />);
    expect(screen.getByText("+2")).toBeTruthy();
    expect(screen.getAllByText("P")).toHaveLength(4);
  });
});
