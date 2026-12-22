"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";

import { Input } from "@/components/ui/input";

const DEBOUNCE_MS = 300;

export function SearchInput({ initialQuery }: { initialQuery: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [value, setValue] = useState(initialQuery);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // While an input method is putting a word together (Chinese, Japanese…), the box
  // holds unfinished text: search once it's done, not on every step.
  const composingRef = useRef(false);

  useEffect(() => {
    return () => clearTimeout(debounceRef.current);
  }, []);

  function search(next: string) {
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      const params = new URLSearchParams(searchParams.toString());
      if (next.trim()) params.set("q", next.trim());
      else params.delete("q");
      // Replace, not push: Back leaves the dashboard rather than stepping through
      // every word typed.
      router.replace(`/dashboard?${params.toString()}`);
    }, DEBOUNCE_MS);
  }

  return (
    <div className="relative w-full max-w-xs">
      <Search className="text-muted-foreground absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
      <Input
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          if (!composingRef.current) search(e.target.value);
        }}
        onCompositionStart={() => {
          composingRef.current = true;
        }}
        onCompositionEnd={(e) => {
          composingRef.current = false;
          search(e.currentTarget.value);
        }}
        placeholder="Search maps and ideas…"
        aria-label="Search maps and ideas"
        className="pl-8"
      />
    </div>
  );
}
