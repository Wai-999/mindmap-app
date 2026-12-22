"use client";

import { Component, lazy, Suspense, type ReactNode } from "react";

import { cn } from "@/lib/utils";

// A note as formatted text — in the details panel and when presenting. The renderer
// (Markdown + maths, a few hundred KB with its fonts) loads the first time a note is
// shown; until then, and if it ever fails to load, the note shows as plain text.
const View = lazy(() => import("./note-markdown-view"));

export const NOTE_PROSE = cn(
  "space-y-2 break-words",
  "[&_a]:underline [&_strong]:font-semibold [&_del]:opacity-70",
  "[&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5",
  "[&_li:has(>input)]:list-none [&_li>input]:mr-1.5",
  "[&_table]:w-full [&_table]:border-collapse [&_table]:text-left",
  "[&_th]:border [&_th]:px-2 [&_th]:py-1 [&_th]:font-semibold [&_td]:border [&_td]:px-2 [&_td]:py-1",
  "[&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden [&_.katex-display]:py-1",
  "[&_code]:bg-muted [&_code]:rounded [&_code]:px-1",
);

export function NoteMarkdown({ text, className }: { text: string; className?: string }) {
  const plain = <p className="whitespace-pre-wrap">{text}</p>;
  return (
    <div className={cn(NOTE_PROSE, className)} data-note-markdown>
      <PlainOnError fallback={plain}>
        <Suspense fallback={plain}>
          <View text={text} />
        </Suspense>
      </PlainOnError>
    </div>
  );
}

class PlainOnError extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
