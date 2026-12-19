import { describe, it, expect, vi, afterEach } from "vitest";
import { render, fireEvent, cleanup } from "@testing-library/react";

import { EditableLabel, getEditableText } from "@/components/editor/nodes/editable-label";

afterEach(cleanup);

function html(markup: string): HTMLElement {
  const el = document.createElement("div");
  el.innerHTML = markup;
  return el;
}

function renderLabel(initialText = "", onCommit = vi.fn()) {
  const view = render(<EditableLabel initialText={initialText} onCommit={onCommit} />);
  const el = view.getByRole("textbox");
  return { el, onCommit };
}

function placeCaretAtEnd(el: HTMLElement) {
  el.focus();
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
}

function paste(el: HTMLElement, data: Record<string, string>) {
  fireEvent.paste(el, { clipboardData: { getData: (type: string) => data[type] ?? "" } });
}

describe("getEditableText", () => {
  it("keeps text nested in inline markup (what pasting from the web produces)", () => {
    // The old reader only looked at direct text nodes and returned "Hello " here.
    expect(getEditableText(html("Hello <span style='font-weight:700'>bold <b>world</b></span>!"))).toBe(
      "Hello bold world!",
    );
  });

  it("turns <br> and block elements into line breaks", () => {
    expect(getEditableText(html("one<br>two"))).toBe("one\ntwo");
    expect(getEditableText(html("<div>one</div><div>two</div>"))).toBe("one\ntwo");
    expect(getEditableText(html("a<div><br></div><div><br></div>"))).toBe("a\n\n");
    expect(getEditableText(html("<p>Para 1</p><p>Para <i>2</i></p>tail"))).toBe("Para 1\nPara 2\ntail");
  });

  it("ignores style/script content", () => {
    expect(getEditableText(html("<style>.x{}</style>Text<script>alert(1)</script>"))).toBe("Text");
  });

  it("keeps Burmese intact", () => {
    expect(getEditableText(html("<span>ငွေကြေး</span>မူဝါဒ"))).toBe("ငွေကြေးမူဝါဒ");
  });
});

describe("EditableLabel", () => {
  it("pastes a styled paragraph as plain text and keeps every word on commit", () => {
    const { el, onCommit } = renderLabel("Start: ");
    placeCaretAtEnd(el);
    paste(el, {
      "text/html": "<p><b>Monetary</b> <span>policy</span></p><p>rates</p>",
      "text/plain": "Monetary policy\r\nrates",
    });
    expect(el.innerHTML).not.toContain("<b>");
    fireEvent.blur(el);
    expect(onCommit).toHaveBeenCalledWith("Start: Monetary policy\nrates");
  });

  it("Enter commits; Shift+Enter adds a line instead", () => {
    const { el, onCommit } = renderLabel("Line 1");
    placeCaretAtEnd(el);
    fireEvent.keyDown(el, { key: "Enter", shiftKey: true });
    expect(el.querySelector("br")).not.toBeNull();
    expect(onCommit).not.toHaveBeenCalled();

    const blur = vi.spyOn(el, "blur");
    fireEvent.keyDown(el, { key: "Enter" });
    expect(blur).toHaveBeenCalled();
  });

  it("Enter that confirms an IME candidate doesn't commit (isComposing, keyCode 229, Safari order)", () => {
    const { el } = renderLabel("x");
    const blur = vi.spyOn(el, "blur");

    fireEvent.keyDown(el, { key: "Enter", isComposing: true });
    fireEvent.keyDown(el, { key: "Enter", keyCode: 229 });
    // Safari: compositionend fires first, then the Enter keydown with isComposing=false.
    fireEvent.compositionStart(el);
    fireEvent.compositionEnd(el);
    fireEvent.keyDown(el, { key: "Enter" });

    expect(blur).not.toHaveBeenCalled();
  });

  it("Esc commits rather than discarding the text", () => {
    const { el } = renderLabel("keep me");
    const blur = vi.spyOn(el, "blur");
    fireEvent.keyDown(el, { key: "Escape" });
    expect(blur).toHaveBeenCalled();
  });

  it("keys typed in the editor never reach the canvas shortcuts", () => {
    const outer = vi.fn();
    const view = render(
      <div onKeyDown={outer}>
        <EditableLabel initialText="x" onCommit={() => {}} />
      </div>,
    );
    fireEvent.keyDown(view.getByRole("textbox"), { key: "Delete" });
    expect(outer).not.toHaveBeenCalled();
  });

  it("shows 'Type to enter text' only while empty", () => {
    const { el } = renderLabel("");
    expect(el.getAttribute("data-empty")).toBe("true");
    expect(el.getAttribute("data-placeholder")).toBe("Type to enter text");
    el.textContent = "typed";
    fireEvent.input(el);
    expect(el.getAttribute("data-empty")).toBeNull();
  });

  it("switches to Burmese line height, lang and no spellcheck as soon as Burmese is typed", () => {
    const { el } = renderLabel("Policy");
    expect(el.getAttribute("spellcheck")).toBe("true");
    el.textContent = "ငွေကြေး Policy";
    fireEvent.input(el);
    expect(el.getAttribute("lang")).toBe("my");
    expect(el.getAttribute("spellcheck")).toBe("false");
    expect(el.className).toContain("leading-[1.6]");
  });
});
