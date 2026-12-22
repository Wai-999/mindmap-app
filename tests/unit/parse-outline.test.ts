import { describe, it, expect } from "vitest";

import { parseOutline } from "@/lib/mindmap/parse-outline";
import { exportToMarkdown } from "@/lib/export/to-markdown";
import type { MindmapNode } from "@/types/mindmap";

const rows = (text: string) => parseOutline(text).items.map((i) => `${"  ".repeat(i.depth)}${i.label}`);

describe("parseOutline", () => {
  it("reads every bullet style, with indentation as depth", () => {
    expect(rows("- A\n  * B\n    + C\n• D\n  ◦ E")).toEqual(["A", "  B", "    C", "D", "  E"]);
  });

  it("reads Western and Myanmar numbering (the numbers are dropped)", () => {
    expect(rows("1. ပထမ\n2) ဒုတိယ\n   ၁။ အခွဲ\n   ၂. နောက်တစ်ခု\n   ၃) တတိယ")).toEqual([
      "ပထမ",
      "ဒုတိယ",
      "  အခွဲ",
      "  နောက်တစ်ခု",
      "  တတိယ",
    ]);
  });

  it("headings make levels, and their lists sit one level below", () => {
    expect(rows("# စာမေးပွဲ\n## Grammar\n- Particles\n- Verbs\n## Essays\n- Essay 1")).toEqual([
      "စာမေးပွဲ",
      "  Grammar",
      "    Particles",
      "    Verbs",
      "  Essays",
      "    Essay 1",
    ]);
  });

  it("check boxes become to-dos", () => {
    const { items } = parseOutline("- [ ] ဝယ်ရန်\n- [x] Done thing\n- [X] Also done");
    expect(items.map((i) => [i.label, i.task?.done])).toEqual([
      ["ဝယ်ရန်", false],
      ["Done thing", true],
      ["Also done", true],
    ]);
  });

  it("a line indented under an item is its note", () => {
    const { items } = parseOutline("- Grammar\n    remember the particles\n    and the verbs\n- Essays");
    expect(items).toEqual([
      { depth: 0, label: "Grammar", note: "remember the particles\nand the verbs" },
      { depth: 0, label: "Essays" },
    ]);
  });

  it("plain lines (no markers anywhere) are a list, tabs and spaces as depth", () => {
    expect(rows("Trip\n\tFlights\n\tHotels\n\t\tBangkok\nBudget")).toEqual(["Trip", "  Flights", "  Hotels", "    Bangkok", "Budget"]);
    expect(rows("Trip\n    Flights\n        Gate")).toEqual(["Trip", "  Flights", "    Gate"]);
  });

  it("a gap in indentation never leaves an idea without a parent", () => {
    expect(rows("- A\n      - B\n- C")).toEqual(["A", "  B", "C"]);
    expect(rows("    - starts indented\n- next")).toEqual(["starts indented", "next"]);
  });

  it("counts what it couldn't use: rules, code blocks, empty bullets", () => {
    const parsed = parseOutline("- A\n---\n```\ncode line\n```\n- \n-   \n- B");
    expect(parsed.items.map((i) => i.label)).toEqual(["A", "B"]);
    expect(parsed.skipped).toBe(6); // a rule, 2 fences, the code line, 2 empty bullets
  });

  it("joins Burmese written in decomposed form into one form (NFC)", () => {
    // ဦ (U+1026) is also written as ဥ + ီ (U+1025 U+102E).
    const decomposed = "ဦးစီး".normalize("NFD");
    expect(decomposed).not.toBe("ဦးစီး".normalize("NFC"));
    expect(parseOutline(`- ${decomposed}`).items[0].label).toBe("ဦးစီး".normalize("NFC"));
  });

  it("reads this app's own Markdown export back the same", () => {
    const n = (id: string, label: string): MindmapNode => ({ id, type: "mindmapNode", position: { x: 0, y: 0 }, data: { label } });
    const md = exportToMarkdown({
      nodes: [n("r", "စာမေးပွဲ [main]"), n("a", "*bold* _x_"), n("b", "a`b")],
      edges: [
        { id: "e1", source: "r", target: "a" },
        { id: "e2", source: "a", target: "b" },
      ],
    });
    expect(rows(md)).toEqual(["စာမေးပွဲ [main]", "  *bold* _x_", "    a`b"]);
  });

  it('"> " lines under an idea are its note — blank lines, lists, code and spacing kept (2b-15)', () => {
    const text = [
      "- ငွေကြေး Money",
      "  > ပထမ စာပိုဒ်",
      "  >",
      "  > - not an idea",
      "  > # nor a heading",
      "  > ```js",
      "  >     code();  ",
      "  > ```",
      "  - Child",
    ].join("\n");
    const parsed = parseOutline(text);
    expect(parsed.items).toEqual([
      {
        depth: 0,
        label: "ငွေကြေး Money",
        note: "ပထမ စာပိုဒ်\n\n- not an idea\n# nor a heading\n```js\n    code();  \n```",
      },
      { depth: 1, label: "Child" },
    ]);
    expect(parsed.skipped).toBe(0);
  });

  it("a quoted line belongs to the idea above it, whatever its indent; headings too", () => {
    expect(parseOutline("- A\n  - B\n> about B").items[1]).toEqual({ depth: 1, label: "B", note: "about B" });
    expect(parseOutline("# Topic\n> what it's about\n- item").items).toEqual([
      { depth: 0, label: "Topic", note: "what it's about" },
      { depth: 1, label: "item" },
    ]);
  });

  it("a note doesn't start or end with blank lines; an all-blank note is none", () => {
    expect(parseOutline("- A\n  >\n  > text\n  >\n  >").items[0].note).toBe("text");
    expect(parseOutline("- A\n  >\n  >  ").items[0]).toEqual({ depth: 0, label: "A" });
  });

  it("quoted lines with no idea above them, or in a plain list, read as before", () => {
    expect(rows("> just a quote\n> another")).toEqual(["> just a quote", "> another"]);
    expect(rows("> first\n- then a list")).toEqual(["> first", "then a list"]);
    // In a plain list a quoted line is a line like any other, its indent its depth.
    expect(rows("Topic\n  > a quoted reply\n  plain reply")).toEqual(["Topic", "  > a quoted reply", "  plain reply"]);
    expect(rows("Topic\n   > three\n      six")).toEqual(["Topic", "  > three", "    six"]);
    expect(rows("> top\n  child")).toEqual(["> top", "  child"]);
  });

  it("<br> inside an item is a line break in the idea's text", () => {
    const { items } = parseOutline("- ပထမ<br>ဒုတိယ\n- a<br/>b<BR />c\n- x<br><br>y\n- <br>edge<br>");
    expect(items.map((i) => i.label)).toEqual(["ပထမ\nဒုတိယ", "a\nb\nc", "x\n\ny", "edge"]);
  });

  it("long labels and notes are cut to what an idea can hold", () => {
    const { items } = parseOutline(`- ${"က".repeat(2500)}\n    ${"n".repeat(12_000)}`);
    expect(items[0].label).toHaveLength(2000);
    expect(items[0].note).toHaveLength(10_000);
  });
});
